"""
Servidor HTTP da IVE — a costura entre o Python e a interface.

Duas famílias de rota, e a diferença entre elas é o projeto inteiro:

    POST /executar          passa pelo MODELO. Para intenção vaga:
                            "confere se tem e-mail repetido na de agosto"
    /sessoes/...            também passa pelo modelo, mas como conversa:
                            vários turnos, plano, PARAR, anexos

    POST /ferramentas/{n}   chama a automação DIRETO, sem IA no meio.
    GET  /historico         Para intenção exata: um botão não precisa de
    GET  /execucoes/{id}    modelo pra ser entendido, e mandar isso pro
                            modelo é mais lento, mais caro e pode errar.

Regra: passa pelo modelo o que precisa de JULGAMENTO. O resto é chamada direta.

O cardápio continua sendo o limite físico — vale igual para as duas famílias.
Ferramenta que não está no registry não é alcançável por rota nenhuma.

Escuta só em 127.0.0.1. Isto NÃO é um servidor de internet: não tem
autenticação, e os dados são de cliente real.
"""

import json
import logging
import os
import tempfile
from contextlib import asynccontextmanager
from pathlib import PureWindowsPath
from typing import Any, Iterator, Literal, Optional

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from . import aprovacao, conexoes, config, envios, fala, janela, logdb, motores, registry, sessao, voz
from .cracha import Cracha
from .loop import rodar
from .motores import ErroDeMotor, local
from .seguranca import CaminhoRecusado
from . import tools  # noqa: F401  (import registra as ferramentas)

_log = logging.getLogger(__name__)


@asynccontextmanager
async def _ciclo(_: FastAPI):
    logdb.inicializar()
    yield


app = FastAPI(title="iVE", version="0.2.0", lifespan=_ciclo)

# A UI roda noutra porta durante o desenvolvimento (Vite = 5173).
# Só localhost: nada de "*" aqui, mesmo sendo uso próprio.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)
# Por último, para ser a de fora: quem não tem crachá não chega nem no CORS.
app.add_middleware(Cracha)


class Pedido(BaseModel):
    texto: str
    usuario: str = "local"
    # Sobrescreve IVE_MOTOR nesta execução — deixa a tela comparar os dois
    # cérebros no mesmo pedido, sem reiniciar nada.
    motor: Optional[str] = None
    # Qual modelo desse motor, pelo nome que veio em /saude. None = o padrão.
    modelo: Optional[str] = None
    # Ações de MUNDO autorizadas para este pedido, por nome.
    #
    # O /executar é um turno só, sem ninguém para perguntar no meio — então
    # a autorização vem ANTES, junto do pedido, e vale só para ele. Lista
    # vazia (o padrão) significa execução somente leitura. Escrita com
    # plano precisa de alguém lendo o plano: isso é a sessão (/sessoes).
    permitir: list[str] = []
    # Força o modo conversa (sem ferramentas). False = o porteiro decide.
    conversa: bool = False


@app.get("/saude")
def saude() -> dict:
    """
    Estado da instalação. A tela usa isto pra saber o que mostrar.

    'motor_pronto' é falso quando o motor escolhido não está utilizável —
    sem chave, ou Ollama fora do ar. Melhor a tela avisar antes do que o
    usuário descobrir clicando.
    """
    # Prazo curto: é esta rota que abre a tela, e ela não espera o Ollama.
    try:
        baixados, sem_ollama = local.instalados(prazo=1.0), None
    except ErroDeMotor as e:
        baixados, sem_ollama = None, e

    pronto, motivo = True, ""
    try:
        if sem_ollama and config.MOTOR == "local":
            raise sem_ollama  # já se sabe: perguntar de novo só faria esperar
        cerebro = motores.escolher()
        descricao = cerebro.descricao
    except ErroDeMotor as e:
        pronto, motivo, descricao = False, str(e), config.MOTOR

    return {
        "ok": True,
        "motor": config.MOTOR,
        "motor_descricao": descricao,
        "motor_pronto": pronto,
        "motor_motivo": motivo,
        "motores": list(motores.MOTORES),
        "modelos": motores.modelos(baixados),
        "modelo": config.MODELO,
        "modelo_local": config.MODELO_LOCAL,
        "tem_chave": bool(config.API_KEY),
        "pasta_dados": str(config.DADOS),
        "ferramentas": registry.listar(),
        "max_iteracoes": config.MAX_ITERACOES,
        # 'voz_carregada' falso só quer dizer que o modelo ainda não subiu
        # pra memória — a primeira transcrição leva alguns segundos a mais.
        "voz_modelo": config.MODELO_VOZ,
        "voz_carregada": voz.pronto(),
        # falar: lista vazia = nenhuma voz baixada, e a interface
        # esconde a opcao em vez de oferecer algo que vai falhar.
        "fala_vozes": fala.disponiveis(),
        "fala_padrao": fala.padrao(),
    }


# --- família 1: passa pelo modelo --------------------------------------

@app.post("/executar")
def executar(p: Pedido) -> dict:
    """
    O loop do agente, igualzinho ao da CLI. Mesma função, outro chamador.

    O rastro de progresso volta junto em 'trilha' — é o que a CLI imprime
    com o callback ao_vivo. Sem streaming ainda; a resposta vem no fim.
    """
    if not p.texto.strip():
        raise HTTPException(400, "Pedido vazio.")

    trilha: list[str] = []
    try:
        resultado = rodar(p.texto, usuario=p.usuario,
                          ao_vivo=trilha.append, motor=p.motor, modelo=p.modelo,
                          portao=aprovacao.permitir_apenas(p.permitir),
                          conversa=p.conversa)
    except ErroDeMotor as e:
        # Motor indisponível: sem chave, ou Ollama fora do ar.
        raise HTTPException(503, str(e))
    return {**resultado, "trilha": trilha}


# --- família 1, com conversa: a sessão ---------------------------------
#
# O /executar é um turno só. A sessão é a conversa: vários turnos, o plano
# esperando a pessoa aprovar, o botão PARAR. O turno roda numa thread (ver
# ive/sessao.py) e a tela acompanha pelo /eventos, que é SSE: uma conexão
# que fica aberta e recebe uma linha a cada coisa que acontece.

class NovaSessao(BaseModel):
    motor: Optional[str] = None
    modelo: Optional[str] = None
    # Ações de MUNDO liberadas na interface (ex.: tocar música). Rascunho
    # nunca entra aqui: escrita com plano é decidida olhando o plano.
    permitir: list[str] = []


class Mensagem(BaseModel):
    texto: str
    # O botão "Só conversa": sem ferramentas neste turno. False = o
    # porteiro decide (ver ive/conversa.py).
    conversa: bool = False


class RespostaDaPessoa(BaseModel):
    pergunta: int
    aprovado: bool
    modo: str = ""     # só para plano: "automatico" ou "passo_a_passo"
    motivo: str = ""


class NovoModo(BaseModel):
    modo: str


def _sessao(sid: str) -> sessao.Sessao:
    try:
        return sessao.obter(sid)
    except KeyError:
        raise HTTPException(404, f"Sessão {sid} não existe.")


@app.post("/sessoes", status_code=201)
def criar_sessao(p: NovaSessao) -> dict:
    try:
        s = sessao.criar(motor=p.motor, permitir=p.permitir, modelo=p.modelo)
    except ErroDeMotor as e:
        raise HTTPException(503, str(e))
    return {"id": s.id}


@app.get("/sessoes")
def listar_sessoes() -> list[dict]:
    """As conversas abertas e o estado de cada uma. O app olha antes de sair."""
    return sessao.abertas()


@app.get("/tela-cheia")
def tela_cheia() -> dict:
    """Alguém apresentando ou vendo um vídeo? A ilha sai da frente."""
    return {"cheia": janela.tela_cheia()}


@app.post("/foco/{vez}")
def foco(vez: Literal["guardar", "devolver"]) -> dict:
    """A ilha vai receber o teclado, ou acabou de usar: ver ive/janela.py."""
    return {"feito": janela.guardar_foco() if vez == "guardar" else janela.devolver_foco()}


@app.post("/sessoes/{sid}/mensagens", status_code=202)
def mandar_mensagem(sid: str, m: Mensagem) -> Response:
    """Começa um turno e volta NA HORA. O resultado chega pelo /eventos."""
    s = _sessao(sid)
    if not m.texto.strip():
        raise HTTPException(400, "Mensagem vazia.")
    try:
        s.mandar(m.texto, conversa=m.conversa)
    except sessao.SessaoOcupada as e:
        raise HTTPException(409, str(e))
    return Response(status_code=202)


def _fluxo(s: sessao.Sessao, desde: int, seguir: bool = False) -> Iterator[str]:
    """
    O SSE em si: texto puro, um evento por bloco, separados por linha vazia.

        id: 7
        data: {"n": 7, "tipo": "trilha", ...}

    O `id` é o que o navegador guarda e devolve no cabeçalho Last-Event-ID
    quando a conexão cai e ele reconecta sozinho.
    """
    n = desde
    while True:
        eventos, terminou = s.eventos_desde(n, espera=15.0, seguir=seguir)
        if not eventos and not terminou:
            # 15 s calado: uma linha de comentário (começa com ':') só pra
            # proxy nenhum achar que a conexão morreu e derrubar.
            yield ": ping\n\n"
            continue
        for e in eventos:
            yield f"id: {e['n']}\ndata: {json.dumps(e, ensure_ascii=False, default=str)}\n\n"
            n = e["n"] + 1
        if terminou:
            return  # a tela abre outro fluxo no próximo turno


@app.get("/sessoes/{sid}/eventos")
def eventos(sid: str, desde: int = 0, seguir: bool = False,
            last_event_id: Optional[str] = Header(default=None)) -> StreamingResponse:
    s = _sessao(sid)
    # O cabeçalho ganha do ?desde: é a memória do próprio navegador do que
    # ele já recebeu. Ele manda o último VISTO, então começamos do seguinte.
    if last_event_id is not None:
        try:
            desde = int(last_event_id) + 1
        except ValueError:
            raise HTTPException(400, "Last-Event-ID precisa ser um número.")
    return StreamingResponse(
        _fluxo(s, desde, seguir),
        media_type="text/event-stream",
        # no-store: nada de cache guardar a conversa. X-Accel-Buffering:
        # avisa proxy (nginx) para não segurar as linhas e mandar em lote.
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/sessoes/{sid}/respostas", status_code=204)
def responder(sid: str, r: RespostaDaPessoa) -> Response:
    s = _sessao(sid)
    try:
        s.responder(r.pergunta, r.aprovado, r.modo, r.motivo)
    except LookupError as e:
        # A pergunta já foi respondida, ou nunca existiu: conflito de
        # estado, não pedido malformado.
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return Response(status_code=204)


@app.put("/sessoes/{sid}/modo", status_code=204)
def trocar_modo(sid: str, novo: NovoModo) -> Response:
    s = _sessao(sid)
    try:
        s.trocar_modo(novo.modo)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return Response(status_code=204)


@app.post("/sessoes/{sid}/parar", status_code=204)
def parar(sid: str) -> Response:
    _sessao(sid).parar()
    return Response(status_code=204)


@app.post("/sessoes/{sid}/anexos", status_code=201)
def anexar(sid: str, arquivo: UploadFile = File(...)) -> dict:
    s = _sessao(sid)
    # Lê no máximo 1 byte além do teto: o bastante pra saber que passou,
    # sem carregar um arquivo gigante inteiro na memória.
    limite = config.MAX_ANEXO_MB * 1024 * 1024
    dados = arquivo.file.read(limite + 1)
    try:
        caminho = s.anexar(arquivo.filename or "", dados)
    except sessao.AnexoRecusado as e:
        raise HTTPException(e.status, str(e))
    return {"caminho": caminho}


@app.delete("/sessoes/{sid}", status_code=204)
def encerrar_sessao(sid: str) -> Response:
    try:
        sessao.encerrar(sid)
    except KeyError:
        raise HTTPException(404, f"Sessão {sid} não existe.")
    return Response(status_code=204)


# --- família 2: chamada direta, sem IA ---------------------------------

@app.get("/ferramentas")
def ferramentas() -> list[dict]:
    return [
        {**spec,
         "efeito": registry.efeito(spec["name"]),
         "escrita": registry.eh_escrita(spec["name"])}
        for spec in registry.especificacao_para_api()
    ]


@app.post("/ferramentas/{nome}")
def chamar_ferramenta(nome: str, entrada: dict[str, Any]) -> Any:
    """
    Executa uma automação sem passar pelo modelo.

    Mesma função que o agente chamaria, mesma jaula de caminhos, mesmo
    registry. A única diferença é quem escolheu os argumentos: aqui foi
    a interface, não o modelo.

    E é por isso que aqui NÃO passa pelo portão de aprovação, mesmo em
    ferramenta de escrita. O portão existe para pôr um humano entre a
    decisão do MODELO e o mundo; nesta rota o humano já é quem decide —
    ele escolheu a ferramenta e os argumentos. Pedir confirmação do que a
    pessoa acabou de mandar fazer é o tipo de aviso que ensina todo mundo
    a clicar "sim" sem ler.

    O que sustenta isso é a rota escutar só em 127.0.0.1. Se um dia o
    servidor abrir para a rede, esta é a primeira porta a revisar.
    """
    try:
        return registry.executar(nome, entrada)
    except registry.FerramentaDesconhecida as e:
        raise HTTPException(404, str(e))
    except CaminhoRecusado as e:
        raise HTTPException(403, str(e))
    except TypeError as e:  # argumento faltando ou a mais
        raise HTTPException(400, f"Argumentos inválidos: {e}")
    except Exception:
        # Arquivo corrompido, ou .txt renomeado: cada biblioteca reclama com
        # um erro diferente, então não há lista de tipos que feche a conta.
        # Só vale para LEITURA de arquivo: numa escrita que parou no meio,
        # "mande de novo" seria conselho ruim.
        if registry.eh_escrita(nome) or "caminho" not in entrada:
            raise
        arquivo = PureWindowsPath(entrada["caminho"]).name
        _log.exception("%s não conseguiu ler '%s'", nome, arquivo)
        saida = ("Confira se ele abre no leitor de PDF e mande de novo."
                 if arquivo.lower().endswith(".pdf") else
                 "Se ele abre no Excel, salve como .xlsx e mande de novo.")
        raise HTTPException(422, f"Não consegui ler '{arquivo}'. {saida}")


class Fala(BaseModel):
    texto: str
    voz: Optional[str] = None
    ritmo: Optional[float] = None


@app.post("/voz/falar")
def falar(p: Fala) -> Response:
    """
    Texto -> WAV, com Piper rodando aqui na maquina.

    Devolve o audio no corpo da resposta, nao um caminho de arquivo: ele
    e consumido pelo <audio> do navegador e morre ali. Nada encosta no
    disco, e disco encostado e disco que alguem esquece de limpar.

    Como /voz/ouvir, NAO e `async def` de proposito: sintetizar ocupa a
    CPU, e o FastAPI joga funcao sincrona num pool de threads. Como
    `async`, isto travaria o servidor inteiro a cada frase.
    """
    if not p.texto.strip():
        raise HTTPException(400, "Texto vazio.")
    # Teto generoso, mas teto: a interface ja quebra em frases, entao um
    # texto gigante aqui e engano.
    if len(p.texto) > 4000:
        raise HTTPException(413, "Texto acima de 4000 caracteres.")

    try:
        wav = fala.sintetizar(p.texto, p.voz, p.ritmo)
    except fala.ErroDeFala as e:
        raise HTTPException(503, str(e))

    return Response(
        content=wav,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )


@app.post("/voz/ouvir")
def ouvir(audio: UploadFile = File(...)) -> dict:
    """
    Áudio -> texto, com Whisper rodando aqui na máquina.

    NÃO é `async def` de propósito: transcrever trava a CPU por segundos,
    e o FastAPI joga funções síncronas num pool de threads. Como `async`,
    isto congelaria o servidor inteiro a cada gravação.

    O resultado volta como TEXTO, não como ação. Quem decide o que fazer
    com ele é a interface — e o desenho é mostrar pro humano conferir antes
    de mandar pro agente. Transcrição errada vira ação errada.
    """
    dados = audio.file.read()
    limite = config.MAX_AUDIO_MB * 1024 * 1024
    if not dados:
        raise HTTPException(400, "Áudio vazio.")
    if len(dados) > limite:
        raise HTTPException(
            413, f"Áudio acima de {config.MAX_AUDIO_MB} MB."
        )

    # O Whisper lê de arquivo, então o clipe encosta no disco. Vai pra pasta
    # temporária do sistema — NUNCA pra dados/, que é a jaula do agente — e
    # é apagado no finally, dê no que der.
    sufixo = os.path.splitext(audio.filename or "")[1] or ".webm"
    caminho = ""
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=sufixo) as tmp:
            tmp.write(dados)
            caminho = tmp.name
        return voz.transcrever(caminho)
    except voz.ErroDeVoz as e:
        raise HTTPException(503, str(e))
    finally:
        if caminho:
            try:
                os.unlink(caminho)
            except OSError:
                pass


@app.get("/historico")
def historico(limite: int = 20) -> list[dict]:
    return logdb.historico(limite)


@app.get("/conversas")
def conversas() -> list[dict]:
    """As conversas que já houve, para a barra da tela."""
    logdb.inicializar()
    return [{"sessao": c["sessao"], "titulo": sessao.sem_anexos(c["pedido"]),
             "quando": c["iniciada_em"], "turnos": c["turnos"]} for c in logdb.conversas()]


@app.get("/conversas/{sid}")
def conversa(sid: str) -> dict:
    """Uma conversa inteira, do registro: serve à de hoje e à de três meses atrás."""
    logdb.inicializar()
    turnos = logdb.conversa(sid)
    if not turnos:
        raise HTTPException(404, f"Conversa {sid} não está no registro.")
    return {"sessao": sid,
            "turnos": [t | {"pedido": sessao.sem_anexos(t["pedido"])} for t in turnos]}


@app.get("/conexoes")
def ver_conexoes() -> list[dict]:
    """O que ela alcança neste computador. Só olha: ver ive/conexoes.py."""
    return conexoes.verificar()


@app.get("/rotinas")
def rotinas() -> list[dict]:
    return envios.cardapio()


@app.get("/execucoes/{execucao_id}")
def execucao(execucao_id: int) -> dict:
    detalhe: Optional[dict] = logdb.detalhe(execucao_id)
    if detalhe is None:
        raise HTTPException(404, f"Execução {execucao_id} não existe.")
    return detalhe
