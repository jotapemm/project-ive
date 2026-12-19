"""
O loop do agente. Este é o miolo da IVE.

    1. manda pro motor: a conversa + cardápio de ferramentas
    2. motor responde texto OU pede ferramenta
    3. se pediu: NÓS julgamos, executamos, devolvemos o resultado, volta ao 1
    4. se respondeu texto: acabou o turno

Uma `Tarefa` é uma conversa: vários turnos, o mesmo histórico. A pessoa
pede, a IVE responde, a pessoa corrige, a IVE lembra do que já foi dito.
`rodar()` é o atalho de um turno só — o /executar, a voz e o terminal.

Antes de escrever, a IVE propõe um plano (ive/plano.py). Aprovado, o plano
vira contrato: cada escrita é conferida contra ele antes de acontecer.

Repare no que NÃO está aqui: nenhuma menção a Claude, Ollama, HTTP ou
chave de API. Quem pensa é o motor (ive/motores/), e ele é trocável por
variável de ambiente. É por isso que o mesmo loop serve pro modelo da
nuvem e pro modelo rodando no seu PC.
"""

import json
import re
import threading
import time
from datetime import date
from typing import Any, Callable, Optional

from . import (andamento, aprovacao, config, conversa as modo_conversa, logdb,
               motores, plano, receitas, registry)
from .motores import Chamada, ErroDeMotor
from .seguranca import CaminhoRecusado
from .texto import MESES
from . import tools  # noqa: F401  (import registra as ferramentas)

# Nome antigo, mantido porque main.py e servidor.py importam por ele.
ErroDeConfiguracao = ErroDeMotor

PARADO_ANTES = "Parado pela pessoa antes de executar."
PAREI = "Parei a pedido da pessoa."
# O que volta pro modelo pelas chamadas que um defeito da própria IVE
# deixou sem resposta. "Pode não ter terminado" porque a que estava
# rodando quando estourou talvez tenha feito parte do serviço.
ERRO_NO_LOTE = ("Não concluída: um erro interno da iVE interrompeu o lote "
                "({erro}). Pode não ter terminado; confira antes de repetir.")

# O que volta pro modelo depois de propor_plano. É texto fixo, e não
# gerado, porque é instrução: diz ao modelo o que ele pode fazer agora.
PLANO_SEM_PASSOS = ("Plano registrado. Não há passo para executar: explique à "
                    "pessoa o que você entendeu e o que falta.")
PLANO_APROVADO = {
    "automatico": ("Plano aprovado no modo automático. Execute os passos; "
                   "escrita fora do plano será barrada para nova aprovação."),
    "passo_a_passo": ("Plano aprovado no modo passo a passo. Cada passo será "
                      "confirmado pela pessoa quando você chegar nele."),
}
# O que volta pro modelo se ele pedir ferramenta num turno de conversa.
# Não deveria acontecer — o motor trava o cardápio —, mas quem garante o
# limite é o loop, e não a boa vontade do motor.
SO_CONVERSA = ("Este turno é só conversa: nenhuma ferramenta roda. Responda em "
               "texto; se precisar ler ou fazer algo, diga à pessoa.")

PLANO_RECUSADO = ("A pessoa não aprovou o plano. Motivo: {motivo}. Não escreva "
                  "nada; ajuste o plano ou pergunte.")


DIAS = ("segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
        "sexta-feira", "sábado", "domingo")


def _hoje() -> date:
    return date.today()


def _por_extenso(d: date) -> str:
    mes = MESES[d.month - 1].replace("marco", "março")
    return f"{DIAS[d.weekday()]}, {d.day} de {mes} de {d.year}"


class Tarefa:
    """
    Uma conversa com a IVE. Cada `turno()` é uma fala da pessoa.

    usuario:        quem está pedindo (vai pro log).
    motor:          sobrescreve IVE_MOTOR nesta conversa.
    modelo:         qual modelo desse motor. None = o do config.
    portao:         quem responde às perguntas de escrita. Ver aprovacao.py.
    decidir_plano:  quem aprova o plano. Padrão: recusa.
    ao_vivo:        callback de progresso (print, fila de eventos...).
    ao_plano:       recebe o plano assim que ele chega, antes da decisão —
                    é como a tela mostra o plano pra pessoa ler.
    ao_usar:        (nome, "comecou"|"terminou", número do passo ou None) em
                    volta de cada ferramenta que roda de verdade. Recusada e
                    propor_plano não contam.
    ao_contar:      (feitos, total, o quê), de ferramenta que sabe contar.
    ao_tabelar:     (nome, resultado) de ferramenta marcada com tabela=True.
    ao_lembrar:     o pedido antigo parecido com este, quando há uma receita.
    parar:          o botão PARAR. Conferido antes de cada ida ao modelo e
                    antes de cada ferramenta.
    sessao:         id da sessão, pra juntar os turnos no log.

    Os dois padrões negam. Quem cria uma Tarefa sem portão nem decisor
    está dizendo "esta conversa só lê" — esquecer não vira permissão.
    """

    def __init__(self, *, usuario: str = "local", motor: Optional[str] = None,
                 portao: Optional[aprovacao.Portao] = None,
                 decidir_plano: Optional[aprovacao.PortaoDePlano] = None,
                 ao_vivo: Optional[Callable[[str], None]] = None,
                 ao_plano: Optional[Callable[[plano.Plano], None]] = None,
                 ao_usar: Optional[Callable[[str, str, Optional[int]], None]] = None,
                 ao_contar: Optional[Callable[[int, int, str], None]] = None,
                 ao_tabelar: Optional[Callable[[str, Any], None]] = None,
                 ao_lembrar: Optional[Callable[[str], None]] = None,
                 parar: Optional[threading.Event] = None,
                 sessao: Optional[str] = None,
                 modelo: Optional[str] = None) -> None:
        self.usuario = usuario
        self.sessao = sessao
        self._aviso = ao_vivo or (lambda _: None)
        self._autorizar = portao or aprovacao.negar_tudo
        self._decidir_plano = decidir_plano or aprovacao.recusar_plano
        self._ao_plano = ao_plano or (lambda _: None)
        self._ao_usar = ao_usar or (lambda _nome, _fase, _passo: None)
        self._ao_contar = ao_contar or (lambda _feitos, _total, _oque: None)
        self._ao_tabelar = ao_tabelar or (lambda _nome, _resultado: None)
        self._ao_lembrar = ao_lembrar or (lambda _texto: None)
        self._parar = parar or threading.Event()

        # Escolhido aqui, e não no turno: motor mal configurado aparece
        # na hora de criar a conversa, não no meio dela.
        self._cerebro = motores.escolher(motor, modelo)
        self._historico: Optional[list] = None

        # O contrato. Vale da aprovação até o próximo plano.
        self.plano: Optional[plano.Plano] = None
        self.modo: Optional[str] = None
        self._aprovados: set[int] = set()  # passos já confirmados (passo a passo)

        # O que a conversa ensina. Quem usa, no fim, é a Sessao.
        self.giros: list[receitas.Giro] = []
        self._falas: list[str] = []          # desde o último plano aprovado
        self._dia = ""  # o último dia que contei ao modelo
        self._lembradas: set[str] = set()    # receita não se repete na conversa

    # --- um turno --------------------------------------------------------

    def turno(self, texto: str, conversa: bool = False) -> dict:
        """
        Uma fala da pessoa. conversa=True: o modelo responde sem ferramenta
        nenhuma (ver ive/conversa.py). Quem decide é quem chama — a sessão
        e o rodar() perguntam ao porteiro e ao botão.
        """
        cerebro = self._cerebro
        logdb.inicializar()
        execucao_id = logdb.abrir_execucao(texto, self.usuario,
                                           cerebro.descricao, sessao=self.sessao)

        # Só quem foi escrito por gente conta como pedido. A lembrança entra
        # depois, e só para o modelo.
        if self.giros and receitas.eh_reclamacao(texto):
            self.giros[-1].reclamou = True
        if conversa:
            # Conversa não entra em receita: nem como pedido, nem buscando uma.
            texto = modo_conversa.AVISO + texto
        else:
            self._falas.append(texto)
            texto = self._com_lembranca(texto, execucao_id)
        # Sem isto o modelo chuta o mês de "esse mês". Vai junto do pedido, e
        # não no prompt: a janela pode ficar aberta de um dia para o outro.
        if (dia := _por_extenso(_hoje())) != self._dia:
            self._dia = dia
            texto = f"{texto}\n\n[Hoje é {dia}.]"

        # O histórico vive enquanto a conversa viver. Acabou a sessão,
        # some da conversa. O que ficou no log ela busca com
        # consultar_historico.
        if self._historico is None:
            self._historico = cerebro.abrir(texto)
        else:
            cerebro.anotar_pedido(self._historico, texto)
        historico = self._historico

        # O plano não é uma mão: não está no registry. Entra no cardápio
        # aqui, e quem atende o pedido dele é o próprio loop.
        cardapio = registry.especificacao_para_api() + [plano.especificacao()]

        passos = 0
        contas = {"tokens_in": 0, "tokens_out": 0, "cache_criacao": 0,
                  "cache_leitura": 0}

        # As chamadas que o modelo pediu e que ainda não têm resposta no
        # histórico, e as respostas já prontas. Se algo estourar no meio
        # do lote, o except responde pelas que faltam: tool_use sem
        # tool_result faria TODA mensagem seguinte da conversa levar 400.
        pedidas: list[Chamada] = []
        resultados: list[tuple[Chamada, Any, bool]] = []

        def encerrar(resposta: str, status: str = "ok") -> dict:
            logdb.fechar_execucao(execucao_id, resposta, contas["tokens_in"],
                                  contas["tokens_out"], status,
                                  contas["cache_criacao"], contas["cache_leitura"])
            return {"resposta": resposta, "execucao_id": execucao_id,
                    "passos": passos, "status": status, "conversa": conversa,
                    "motor": cerebro.descricao, **contas}

        try:
            for _ in range(config.MAX_ITERACOES):
                if self._parar.is_set():
                    return encerrar(PAREI, "parado")

                r = cerebro.conversar(historico, cardapio, so_texto=conversa)
                for campo in contas:
                    contas[campo] += getattr(r, campo)

                # Só 'ferramenta' continua o loop. O resto encerra — mas por
                # motivos diferentes, e dois deles NÃO são resposta pronta.
                #
                # Esses dois também não entram no histórico: um turno
                # cortado pode terminar num pedido de ferramenta pela
                # metade, sem resultado, e a API recusaria o turno seguinte.
                # O histórico fica terminando na vez da pessoa, e o próximo
                # pedido dela se junta a essa mensagem (anotar_pedido).
                if r.parada == "truncado":
                    # Devolver texto cortado como se fosse a resposta final é
                    # pior que falhar: parece completo e não está.
                    return encerrar(
                        f"Resposta truncada — {r.detalhe}. Aumente IVE_MAX_TOKENS "
                        f"ou quebre o pedido em partes.\n\n--- trecho recebido ---"
                        f"\n{r.texto}",
                        "truncado",
                    )

                if r.parada == "recusado":
                    return encerrar(
                        "O modelo recusou o pedido por política de segurança"
                        + (f" ({r.detalhe})." if r.detalhe else "."),
                        "recusado",
                    )

                if r.parada != "ferramenta":
                    # A resposta final também fica no histórico: é ela que
                    # o próximo turno vai lembrar.
                    if r.bruto:
                        cerebro.anotar_resposta(historico, r)
                    return encerrar(r.texto)

                # O motor pediu ferramenta(s). Nós julgamos e executamos.
                cerebro.anotar_resposta(historico, r)
                pedidas, resultados = list(r.chamadas), []
                parado = False

                for chamada in r.chamadas:
                    # Parou no meio do lote: esta e as que faltam NÃO rodam,
                    # mas cada uma ganha resposta — a API exige um
                    # tool_result para cada pedido, ou recusa o turno.
                    if parado or self._parar.is_set():
                        parado = True
                        logdb.registrar_chamada(execucao_id, chamada.nome,
                                                chamada.entrada,
                                                {"erro": PARADO_ANTES},
                                                PARADO_ANTES, 0)
                        resultados.append((chamada, {"erro": PARADO_ANTES}, True))
                        continue

                    if conversa:
                        logdb.registrar_chamada(execucao_id, chamada.nome,
                                                chamada.entrada,
                                                {"erro": SO_CONVERSA}, SO_CONVERSA, 0)
                        resultados.append((chamada, {"erro": SO_CONVERSA}, True))
                        continue

                    passos += 1
                    self._aviso(f"  → {chamada.nome}("
                                f"{json.dumps(chamada.entrada, ensure_ascii=False)})")
                    resultados.append(self._atender(chamada, execucao_id))

                cerebro.anotar_resultados(historico, resultados)
                pedidas = []
                if parado:
                    return encerrar(PAREI, "parado")

            return encerrar(
                f"Parei após {config.MAX_ITERACOES} idas e voltas sem concluir. "
                "Provavelmente a tarefa precisa ser quebrada em partes menores.",
                "teto_atingido",
            )

        except Exception as e:  # noqa: BLE001
            if pedidas:
                # Primeiro o histórico, depois o log: se quem estourou foi
                # o banco, o log pode estourar de novo — o histórico não.
                # As respostas seguem a ordem dos pedidos, então as que
                # faltam são as do fim.
                falha = {"erro": ERRO_NO_LOTE.format(erro=e)}
                cerebro.anotar_resultados(
                    historico,
                    resultados + [(c, falha, True) for c in pedidas[len(resultados):]],
                )
            logdb.fechar_execucao(execucao_id, f"ERRO: {e}", contas["tokens_in"],
                                  contas["tokens_out"], "erro",
                                  contas["cache_criacao"], contas["cache_leitura"])
            raise

    def _com_lembranca(self, texto: str, execucao_id: int) -> str:
        """
        Põe junto do pedido a receita de um trabalho parecido, se houver.

        Vai pronta, e não como ferramenta que o modelo chamaria: no motor
        local cada ida a mais custa dezenas de segundos. E só em sessão,
        que é onde há quem aprove um plano.
        """
        if not self.sessao:
            return texto
        receita = receitas.procurar(texto)
        if receita is None:
            return texto
        lembranca = receitas.como_lembranca(receita)
        if lembranca in self._lembradas:
            return texto
        self._lembradas.add(lembranca)
        # No log, para dar para responder "de onde ela tirou isso?".
        logdb.registrar_chamada(execucao_id, "(receita)", {}, lembranca)
        # A receita guarda lacunas ("os conferidos de {mes}"): na tela, um "…".
        self._ao_lembrar(re.sub(r"\{\w+\}", "…", receita["pedidos"][-1]))
        return f"{texto}\n\n{lembranca}"

    # --- uma chamada -----------------------------------------------------

    def _atender(self, chamada: Chamada, execucao_id: int) -> tuple[Chamada, Any, bool]:
        """Julga, executa e registra UMA chamada. Devolve (chamada, saída, é_erro)."""
        inicio = time.time()

        if chamada.nome == plano.NOME:
            saida, erro = self._propor(chamada.entrada, execucao_id)
            if erro:
                self._aviso(f"    ✗ plano recusado pelo sistema: {erro}")
        else:
            negacao = self._julgar(chamada, execucao_id)
            if negacao:
                # A recusa volta ao MODELO como resultado da ferramenta, e
                # não como exceção: ele precisa saber que foi negado pra
                # explicar ao usuário, em vez de a execução morrer sem
                # resposta. É o mesmo tratamento do caminho recusado.
                self._aviso(f"    ⛔ recusado: {negacao}")
                saida, erro = {"erro": negacao}, negacao
            else:
                passo = plano.passo_de(self.plano, chamada.nome, chamada.entrada)
                self._ao_usar(chamada.nome, "comecou", passo)
                with andamento.ouvindo(self._ao_contar):
                    saida, erro = self._executar(chamada)
                self._ao_usar(chamada.nome, "terminou", passo)
                if erro:
                    self._aviso(f"    ✗ {erro}")
                elif registry.eh_tabela(chamada.nome):
                    self._ao_tabelar(chamada.nome, saida)

        if self.plano is not None and self.giros and chamada.nome != plano.NOME:
            self.giros[-1].chamadas.append((chamada.nome, chamada.entrada, saida, erro))

        ms = int((time.time() - inicio) * 1000)
        logdb.registrar_chamada(execucao_id, chamada.nome, chamada.entrada,
                                saida, erro, ms, inteira=registry.eh_tabela(chamada.nome))
        return chamada, registry.para_o_modelo(chamada.nome, saida), erro is not None

    def _propor(self, entrada: dict, execucao_id: int) -> tuple[dict, Optional[str]]:
        """O modelo propôs um plano. Mostra, pede a decisão, vira (ou não) contrato."""
        try:
            proposto = plano.ler_plano(entrada)
        except plano.ErroDePlano as e:
            return {"erro": str(e)}, str(e)  # volta pro modelo corrigir

        self._ao_plano(proposto)

        if not proposto.passos:
            # Nada a executar: o plano serve só pra dizer o que a IVE
            # entendeu e o que não consegue. Não há o que aprovar.
            self._trocar_contrato(None, None)
            return {"resultado": PLANO_SEM_PASSOS}, None

        d = self._decidir_plano(proposto)
        # Aprovado com um modo que não existe é recusa: na dúvida, não escreve.
        aprovado = d.aprovado and d.modo in plano.MODOS
        if d.aprovado and not aprovado:
            motivo = f"modo '{d.modo}' não existe"
        else:
            motivo = d.motivo
        logdb.registrar_decisao(execucao_id, "plano", proposto.entendimento,
                                aprovado, motivo, proposto.para_dict())

        if not aprovado:
            self._trocar_contrato(None, None)
            return {"resultado": PLANO_RECUSADO.format(
                motivo=motivo or "não informado")}, None

        self._trocar_contrato(proposto, d.modo)
        self.giros.append(receitas.Giro(self._falas, proposto))
        self._falas = []
        return {"resultado": PLANO_APROVADO[d.modo]}, None

    def _trocar_contrato(self, novo: Optional[plano.Plano], modo: Optional[str]) -> None:
        # Plano novo zera os passos confirmados: o "sim" foi dado a outro plano.
        self.plano, self.modo, self._aprovados = novo, modo, set()

    def trocar_modo(self, modo: str) -> None:
        """Vale já na próxima escrita. Sem plano aprovado não há o que mudar."""
        if self.plano is not None:
            self.modo = modo

    def _julgar(self, chamada: Chamada, execucao_id: int) -> Optional[str]:
        """
        O contrato, na hora da chamada. Devolve o motivo da recusa, ou None.

        Leitura passa livre: perguntar a cada uma treinaria a pessoa a
        aprovar no automático, que é como um portão deixa de valer.
        """
        try:
            veredito, passo = plano.classificar(self.plano, self.modo,
                                                self._aprovados, chamada.nome,
                                                chamada.entrada)
        except registry.FerramentaDesconhecida as e:
            return str(e)
        if veredito == "livre":
            return None

        pedido = aprovacao.Pedido(chamada.nome, chamada.entrada,
                                  tipo=veredito, passo=passo)
        d = self._autorizar(pedido)
        logdb.registrar_decisao(execucao_id, veredito, pedido.resumo(),
                                d.aprovado, d.motivo)
        if not d.aprovado:
            # Recusa sem motivo continua sendo recusa.
            return d.motivo or "Não autorizado pela pessoa."
        if veredito == "passo" and passo is not None:
            self._aprovados.add(passo.numero)
        return None

    @staticmethod
    def _executar(chamada: Chamada) -> tuple[Any, Optional[str]]:
        try:
            return registry.executar(chamada.nome, chamada.entrada), None
        except (CaminhoRecusado, registry.FerramentaDesconhecida) as e:
            # Erro previsto: devolvemos ao modelo pra ele se corrigir.
            return {"erro": str(e)}, str(e)
        except TypeError as e:
            # Argumento faltando ou a mais — modelo pequeno erra muito
            # o schema, e precisa saber disso pra tentar de novo.
            return {"erro": f"Argumentos inválidos: {e}"}, str(e)
        except Exception as e:  # noqa: BLE001
            return {"erro": f"{type(e).__name__}: {e}"}, str(e)


def rodar(pedido: str, usuario: str = "local",
          ao_vivo: Optional[Callable[[str], None]] = None,
          motor: Optional[str] = None,
          portao: Optional[aprovacao.Portao] = None,
          decidir_plano: Optional[aprovacao.PortaoDePlano] = None,
          modelo: Optional[str] = None, conversa: bool = False) -> dict:
    """
    Uma tarefa de um turno só, do começo ao fim. Ver `Tarefa`.

    conversa=True força o modo conversa; False deixa o porteiro decidir.

    O padrão do portão e do decisor de plano é negar. Quem chama sem
    passar um está dizendo "esta execução é só leitura" — e é assim que
    tem que ser: esquecer o argumento não pode virar permissão.
    """
    return Tarefa(usuario=usuario, motor=motor, modelo=modelo, portao=portao,
                  decidir_plano=decidir_plano, ao_vivo=ao_vivo).turno(
        pedido, conversa=modo_conversa.decidir(pedido, conversa))
