"""
A sessão: uma Tarefa rodando em segundo plano, conversando com a tela.

Até aqui o loop era síncrono: o pedido entrava, a resposta saía, e ninguém
podia ser consultado no meio. Com plano e contrato isso não serve mais — a
IVE precisa PARAR no meio do turno e esperar a pessoa aprovar o plano, ou
o passo, ou a escrita fora do plano.

O desenho, em três peças:

    thread    o turno roda numa thread separada; quando precisa da pessoa,
              ela dorme esperando a resposta (ou o PARAR)
    eventos   tudo o que acontece vira um evento numerado numa lista: o
              pedido, a trilha, o plano, a pergunta, a ferramenta em uso, a
              resposta. A tela lê a lista pelo número (ver
              /sessoes/{id}/eventos, que é SSE)
    cadeado   uma Condition protege estado, eventos e a pergunta pendente.
              Quem espera (a thread, o SSE) dorme nela; quem muda acorda
              todo mundo com notify_all()

A sessão vive na memória do servidor. Reiniciou, sumiu — o que fica é o
log (ive/logdb.py), com cada turno marcado com o id da sessão.
"""

import itertools
import logging
import os
import threading
import time
import uuid
from dataclasses import asdict, dataclass
from pathlib import PureWindowsPath
from typing import Iterable, Optional

from . import config, conversa as modo_conversa, loop, plano, receitas
from .aprovacao import Decisao, DecisaoPlano, Pedido
from .motores import ErroDeMotor
from .seguranca import EXTENSOES_PERMITIDAS
from .tools import excel

_log = logging.getLogger(__name__)

ESTADOS = ("pronta", "rodando", "esperando_voce", "encerrada")

# Caracteres que o Windows não aceita em nome de arquivo. O ':' é o mais
# traiçoeiro: "nota.pdf:x" não dá erro — grava num "fluxo escondido"
# dentro de nota.pdf.
_PROIBIDOS = set('<>:"|?*')


class SessaoOcupada(Exception):
    """A sessão já está trabalhando (ou foi encerrada). Vira 409 na rota."""


class AnexoRecusado(Exception):
    """Anexo que não entra. `status` é o código HTTP que a rota devolve."""

    def __init__(self, mensagem: str, status: int) -> None:
        super().__init__(mensagem)
        self.status = status


# Segundos entre uma contagem e outra na tela.
CADENCIA = 0.15

# Como começa o pedido que leva arquivos. Vai para o modelo e para o log.
COM_ANEXOS = "Arquivos que anexei nesta mensagem (na pasta de dados):"


def sem_anexos(pedido: str) -> str:
    """O pedido como a pessoa escreveu, sem os arquivos que foram na frente."""
    if pedido.startswith(COM_ANEXOS):
        return pedido.partition("\n\n")[2]
    return modo_conversa.sem_anexos(pedido)


@dataclass
class _Pergunta:
    id: int
    categoria: str              # plano | passo | fora_do_plano | mundo
    resposta: Optional[tuple] = None   # (aprovado, modo, motivo) quando respondida


class Sessao:
    def __init__(self, motor: Optional[str] = None, permitir: Iterable[str] = (),
                 usuario: str = "local", modelo: Optional[str] = None) -> None:
        # uuid4 é aleatório: ninguém adivinha o id da sessão de outra pessoa.
        self.id = uuid.uuid4().hex[:12]
        # Só vale para ação de mundo — a mesma regra de permitir_apenas.
        self._permitir = set(permitir)

        # RLock e não Lock: _emitir pode ser chamado por quem já está
        # segurando o cadeado, e um Lock comum travaria nele mesmo.
        self._cond = threading.Condition(threading.RLock())
        self._estado = "pronta"
        self._eventos: list[dict] = []
        self._pendente: Optional[_Pergunta] = None
        self._ids = itertools.count(1)
        self._anexos: list[str] = []      # chegaram e ainda não foram mencionados
        self._parar = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._contou = 0.0                # quando saiu a última contagem

        self._tarefa = loop.Tarefa(
            usuario=usuario,
            motor=motor,
            modelo=modelo,
            portao=self._portao,
            decidir_plano=self._decidir_plano,
            ao_vivo=lambda t: self._emitir({"tipo": "trilha", "texto": t}),
            ao_plano=lambda p: self._emitir({"tipo": "plano", "plano": p.para_dict()}),
            ao_usar=lambda nome, fase, passo: self._emitir(
                {"tipo": "ferramenta", "nome": nome, "fase": fase, "passo": passo}),
            ao_contar=self._contar,
            ao_tabelar=lambda nome, resultado: self._emitir(
                {"tipo": "dados", "nome": nome, "resultado": resultado}),
            ao_lembrar=lambda t: self._emitir({"tipo": "lembrou", "texto": t}),
            parar=self._parar,
            sessao=self.id,
        )

    # --- estado e eventos ------------------------------------------------

    @property
    def estado(self) -> str:
        with self._cond:
            return self._estado

    def _emitir(self, evento: dict) -> None:
        with self._cond:
            # O número é a posição na lista: é o que a tela manda de volta
            # ao reconectar ("já vi até o 41, me dá do 42 pra frente").
            self._eventos.append({"n": len(self._eventos), "t": round(time.time(), 3), **evento})
            self._cond.notify_all()

    def _contar(self, feitos: int, total: int, oque: str) -> None:
        # Uma planilha de mil linhas não vira mil eventos: a tela não lê mais
        # que alguns por segundo. O último sempre sai, senão pararia em 98%.
        agora = time.monotonic()
        if 0 < feitos < total and agora - self._contou < CADENCIA:
            return
        self._contou = agora
        self._emitir({"tipo": "andamento", "feitos": feitos, "total": total, "oque": oque})

    def _mudar_estado(self, novo: str) -> None:
        with self._cond:
            self._estado = novo
            self._emitir({"tipo": "estado", "estado": novo})

    def eventos_desde(self, n: int, espera: float = 15.0,
                      seguir: bool = False) -> tuple[list[dict], bool]:
        """
        Os eventos de número >= n. Se não houver nenhum, espera até `espera`
        segundos por um.

        O bool diz "acabou, pode fechar a conexão": a sessão está parada
        (pronta ou encerrada) e não há evento depois destes. As duas coisas
        são olhadas sob o MESMO cadeado — olhar uma, soltar, e olhar a outra
        deixaria escapar um evento que chegasse no meio.

        `seguir` é de quem acompanha a conversa inteira, e não um turno só:
        aí só o encerramento acaba. É como a ilha e a janela ficam iguais,
        mesmo quando o pedido foi feito na outra.
        """
        prazo = time.monotonic() + espera
        with self._cond:
            while True:
                novos = self._eventos[max(n, 0):]
                parada = self._estado == "encerrada" or (
                    self._estado == "pronta" and not seguir)
                if novos or parada:
                    return list(novos), parada
                restante = prazo - time.monotonic()
                if restante <= 0:
                    return [], False
                self._cond.wait(restante)

    # --- a pessoa fala ---------------------------------------------------

    def mandar(self, texto: str, conversa: bool = False) -> None:
        """conversa=True: o botão "Só conversa" está ligado. Senão, o porteiro decide."""
        with self._cond:
            if self._estado == "encerrada":
                raise SessaoOcupada("A sessão foi encerrada. Abra outra.")
            if self._estado in ("rodando", "esperando_voce"):
                raise SessaoOcupada(
                    "A iVE ainda está trabalhando no pedido anterior. "
                    "Espere terminar ou aperte Parar."
                )
            # Como a pessoa escreveu: o que vai para o modelo ganha os anexos.
            self._emitir({"tipo": "pedido", "texto": texto})
            anexos, self._anexos = self._anexos, []
            # A pessoa falou de novo: os dois freios se soltam aqui, e só
            # aqui. Quem é freado nunca solta o próprio freio.
            self._parar.clear()
            excel.liberar()
            # Estado e evento ANTES de soltar a thread: quem abrir o SSE
            # logo depois já encontra "rodando", e não um "pronta" velho
            # que fecharia a conexão na hora.
            self._mudar_estado("rodando")

        self._thread = threading.Thread(target=self._rodar,
                                        args=(texto, anexos, conversa),
                                        name=f"sessao-{self.id}", daemon=True)
        self._thread.start()

    @staticmethod
    def _montar(texto: str, anexos: list[str], forcado: bool) -> tuple[str, bool]:
        """
        (o pedido como vai pro modelo, é conversa?). Roda na thread da
        tarefa: ler PDF e acordar o porteiro levam tempo, e o cadeado da
        sessão não pode ficar preso nisso.
        """
        conversa = modo_conversa.decidir(texto, forcado)
        if conversa and anexos:
            # Sem ferramenta a IVE não abre arquivo: o texto vai junto.
            lido = modo_conversa.com_anexos(texto, anexos)
            if lido is not None:
                return lido, True
            # Planilha não dá pra ler assim. Se foi o porteiro que achou
            # que era conversa, vira tarefa: sem as mãos a IVE não veria o
            # arquivo. Se foi a PESSOA que pediu conversa, vale a escolha dela.
            conversa = forcado
        if anexos:
            lista = "\n".join(f"- {c}" for c in anexos)
            texto = f"{COM_ANEXOS}\n{lista}\n\n{texto}"
        return texto, conversa

    def _rodar(self, texto: str, anexos: list[str], forcado: bool) -> None:
        try:
            pedido, conversa = self._montar(texto, anexos, forcado)
            resultado = self._tarefa.turno(pedido, conversa=conversa)
            self._emitir({"tipo": "resposta", "resultado": resultado})
        except ErroDeMotor as e:
            self._emitir({"tipo": "erro", "texto": str(e)})
        except Exception as e:  # noqa: BLE001
            # A thread não pode morrer calada: a tela ficaria "rodando"
            # pra sempre. Todo erro vira evento.
            self._emitir({"tipo": "erro", "texto": f"{type(e).__name__}: {e}"})
        finally:
            with self._cond:
                if self._estado != "encerrada":
                    self._mudar_estado("pronta")

    def responder(self, pergunta_id: int, aprovado: bool, modo: str = "",
                  motivo: str = "") -> None:
        with self._cond:
            p = self._pendente
            if p is None or p.id != pergunta_id or p.resposta is not None:
                raise LookupError(f"A pergunta {pergunta_id} não está esperando resposta.")
            if p.categoria == "plano" and aprovado and modo not in plano.MODOS:
                raise ValueError(
                    f"Para aprovar o plano, escolha o modo: {', '.join(plano.MODOS)}."
                )
            self._responder(p, aprovado, modo, motivo)

    def _responder(self, p: _Pergunta, aprovado: bool, modo: str, motivo: str) -> None:
        # Chamado com o cadeado na mão.
        p.resposta = (aprovado, modo, motivo)
        self._emitir({"tipo": "pergunta_respondida", "id": p.id, "aprovado": aprovado})
        self._cond.notify_all()

    def trocar_modo(self, modo: str) -> None:
        """A pessoa mudou o modo na caixa, com um plano já aprovado ou não."""
        if modo not in plano.MODOS:
            raise ValueError(f"Modo inválido. Use um destes: {', '.join(plano.MODOS)}.")
        self._tarefa.trocar_modo(modo)

    def parar(self) -> None:
        """O botão PARAR: freia o loop, o Excel, e nega a pergunta pendente."""
        self._parar.set()
        excel.parar()
        with self._cond:
            p = self._pendente
            if p is not None and p.resposta is None:
                self._responder(p, False, "", "Parado pela pessoa.")

    def encerrar(self) -> None:
        self.parar()
        with self._cond:
            if self._estado == "encerrada":
                return
            self._mudar_estado("encerrada")
        # Só agora: a correção pode vir até a última mensagem.
        try:
            receitas.aprender(list(self._tarefa.giros))
        except Exception:  # noqa: BLE001
            # Deixar de aprender é ruim; deixar de encerrar seria pior.
            _log.exception("A sessão %s encerrou sem aprender", self.id)

    # --- anexos ------------------------------------------------------------

    def anexar(self, nome: str, dados: bytes) -> str:
        """
        Guarda um arquivo que a pessoa mandou. Devolve o caminho dentro de
        dados/, que é o que o modelo usa nas ferramentas.

        O nome vem do navegador, então é tratado como suspeito: fica só o
        nome final (sem pasta nenhuma), e com extensão da lista.
        """
        # PureWindowsPath entende / e \ como separador — o .name joga fora
        # qualquer "..\..\" ou "C:\Users\..." que viesse junto.
        limpo = PureWindowsPath(nome or "").name.strip()
        extensao = os.path.splitext(limpo)[1].lower()
        if extensao not in EXTENSOES_PERMITIDAS:
            raise AnexoRecusado(
                f"Tipo de arquivo não aceito: '{extensao or 'sem extensão'}'. "
                f"Aceitos: {', '.join(sorted(EXTENSOES_PERMITIDAS))}.", 415)
        if any(c in _PROIBIDOS or ord(c) < 32 for c in limpo):
            raise AnexoRecusado(f"Nome de arquivo inválido no Windows: '{limpo}'.", 400)
        if not dados:
            raise AnexoRecusado("O arquivo chegou vazio.", 400)
        if len(dados) > config.MAX_ANEXO_MB * 1024 * 1024:
            raise AnexoRecusado(
                f"Arquivo maior que {config.MAX_ANEXO_MB} MB.", 413)

        # A pasta é calculada AGORA, e não guardada: config.DADOS pode ter
        # mudado (nos testes, muda).
        pasta = config.DADOS / "anexos" / self.id
        pasta.mkdir(parents=True, exist_ok=True)
        (pasta / limpo).write_bytes(dados)  # mesmo nome: substitui

        relativo = f"anexos/{self.id}/{limpo}"
        with self._cond:
            if relativo not in self._anexos:
                self._anexos.append(relativo)
        return relativo

    # --- as ligações com a Tarefa ----------------------------------------

    def _perguntar(self, categoria: str, resumo: str, passo: Optional[dict],
                   plano_dict: Optional[dict]) -> Optional[tuple]:
        """
        Roda na thread da tarefa. Publica a pergunta e DORME até a pessoa
        responder — ou apertar PARAR, ou encerrar. None = não houve resposta.
        """
        with self._cond:
            if self._parar.is_set() or self._estado == "encerrada":
                return None
            p = _Pergunta(next(self._ids), categoria)
            self._pendente = p
            self._mudar_estado("esperando_voce")
            self._emitir({"tipo": "pergunta", "pergunta": {
                "id": p.id, "categoria": categoria, "resumo": resumo,
                "passo": passo, "plano": plano_dict,
            }})
            # wait() solta o cadeado enquanto dorme — é isso que deixa o
            # responder() e o parar() entrarem — e pega de volta ao acordar.
            while p.resposta is None:
                self._cond.wait()
            self._pendente = None
            if self._estado != "encerrada":
                self._mudar_estado("rodando")
            return p.resposta

    def _portao(self, pedido: Pedido) -> Decisao:
        if pedido.tipo == "mundo" and pedido.ferramenta in self._permitir:
            return Decisao(True, "liberada na interface")
        passo = asdict(pedido.passo) if pedido.passo is not None else None
        r = self._perguntar(pedido.tipo, pedido.resumo(), passo, None)
        if r is None:
            return Decisao(False, "Parado pela pessoa.")
        aprovado, _modo, motivo = r
        return Decisao(aprovado, motivo or ("aprovado na tela" if aprovado
                                            else "Recusado pela pessoa."))

    def _decidir_plano(self, p: plano.Plano) -> DecisaoPlano:
        r = self._perguntar("plano", p.entendimento, None, p.para_dict())
        if r is None:
            return DecisaoPlano(False, motivo="Parado pela pessoa.")
        aprovado, modo, motivo = r
        return DecisaoPlano(aprovado, modo if aprovado else "", motivo)


# --- as sessões abertas no servidor ----------------------------------------

_SESSOES: dict[str, Sessao] = {}
_trava = threading.Lock()


def criar(motor: Optional[str] = None, permitir: Iterable[str] = (),
          modelo: Optional[str] = None) -> Sessao:
    s = Sessao(motor=motor, permitir=permitir, modelo=modelo)
    with _trava:
        _SESSOES[s.id] = s
    return s


def obter(id: str) -> Sessao:
    """KeyError se não existir — a rota transforma em 404."""
    with _trava:
        return _SESSOES[id]


def abertas() -> list[dict]:
    with _trava:
        lista = list(_SESSOES.values())
    # Fora do cadeado: `estado` pega o cadeado da sessão.
    return [{"id": s.id, "estado": s.estado, "eventos": len(s._eventos)} for s in lista]


def encerrar(id: str) -> None:
    with _trava:
        s = _SESSOES.pop(id)
    s.encerrar()
