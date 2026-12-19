"""
Peças compartilhadas pelos testes. O pytest carrega este arquivo sozinho,
antes de qualquer test_*.py — não precisa importar.

A principal é o MotorRoteiro: um motor que NÃO chama a API. Ele devolve
respostas escritas de antemão, no formato exato da Anthropic, e a cada ida
confere se o histórico que o loop montou seria aceito pela API de verdade.
É assim que se testa o loop inteiro sem gastar token: o roteiro faz o
papel do Claude, e o que se prova é o que o NOSSO código faz com ele.
"""

import copy
import itertools
from types import SimpleNamespace

import httpx
import pytest

from ive import motores, registry
from ive.motores.base import Chamada, Resposta
from ive.motores.nuvem import MotorNuvem
from ive.registry import Alvo
from ive.seguranca import chave_de_arquivo

_ids = itertools.count(1)


# --- respostas de roteiro ----------------------------------------------

def texto(t: str) -> Resposta:
    """O modelo responde em texto e encerra o turno."""
    return Resposta(texto=t, parada="fim", bruto=[{"type": "text", "text": t}])


def chamadas(*pedidos: tuple[str, dict]) -> Resposta:
    """O modelo pede uma ou mais ferramentas, num lote só."""
    lista = [Chamada(f"toolu_{next(_ids)}", nome, entrada) for nome, entrada in pedidos]
    bruto = [{"type": "tool_use", "id": c.id, "name": c.nome, "input": c.entrada}
             for c in lista]
    return Resposta(parada="ferramenta", chamadas=lista, bruto=bruto)


# --- o histórico que a API aceita --------------------------------------

def historico_valido(historico: list) -> None:
    """
    As regras da API que um loop costuma quebrar. Falha com AssertionError
    dizendo qual — no teste, isso aparece como o erro 400 que seria.
    """
    assert historico and historico[0]["role"] == "user", "tem que começar pela pessoa"
    for anterior, atual in zip(historico, historico[1:]):
        assert anterior["role"] != atual["role"], \
            f"dois turnos '{atual['role']}' seguidos: a API recusa com 400"
    assert historico[-1]["role"] == "user", "a última fala antes do modelo é da pessoa"

    for i, msg in enumerate(historico):
        if msg["role"] != "assistant":
            continue
        pedidos = {b["id"] for b in msg["content"] if b.get("type") == "tool_use"}
        if not pedidos:
            continue
        assert i + 1 < len(historico), "tool_use sem resposta no fim do histórico"
        seguinte = historico[i + 1]["content"]
        assert isinstance(seguinte, list), "depois de tool_use vem lista de tool_result"
        tipos = [b.get("type") for b in seguinte]
        # tool_result primeiro; texto, se houver, só depois de todos eles
        n = sum(1 for t in tipos if t == "tool_result")
        assert tipos[:n] == ["tool_result"] * n, "tool_result tem que vir antes do texto"
        respondidos = {b["tool_use_id"] for b in seguinte if b.get("type") == "tool_result"}
        assert respondidos == pedidos, f"tool_use sem tool_result: {pedidos - respondidos}"


class MotorRoteiro(MotorNuvem):
    """MotorNuvem de verdade, menos a ida à API."""

    def __init__(self, respostas):
        # Não chama o __init__ do pai: ele exige chave de API. O resto
        # (abrir, anotar_*) é o código real da nuvem, de propósito.
        self._respostas = list(respostas)
        self.vistos: list[list] = []          # o histórico de cada ida
        self.cardapios: list[list] = []       # o cardápio de cada ida
        self.so_texto: list[bool] = []        # cada ida foi em modo conversa?

    @property
    def descricao(self) -> str:
        return "roteiro"

    def conversar(self, historico, ferramentas, so_texto=False):
        historico_valido(historico)
        self.so_texto.append(so_texto)
        self.vistos.append(copy.deepcopy(historico))
        self.cardapios.append(ferramentas)
        assert self._respostas, "o loop pediu mais respostas do que o roteiro tem"
        return self._respostas.pop(0)


@pytest.fixture(autouse=True)
def porteiro_desligado(monkeypatch):
    """
    Em todo teste o porteiro "não está treinado": todo pedido é tarefa,
    como era antes do modo conversa. O modelo treinado não vai pro git, e
    teste que depende do que tem na máquina não é teste. Quem quer o
    porteiro escreve as chances que ele daria (ver test_conversa.py).
    """
    from ive import porteiro

    def nao_treinado(_texto):
        raise porteiro.PorteiroNaoTreinado("desligado nos testes")

    monkeypatch.setattr(porteiro, "chances", nao_treinado)


@pytest.fixture(autouse=True)
def memoria_descartavel(monkeypatch, tmp_path):
    """Em todo teste: o que a IVE aprendeu de verdade não entra nem é tocado."""
    monkeypatch.setattr("ive.config.MEMORIA", tmp_path / "memoria")


@pytest.fixture
def roteiro(monkeypatch, tmp_path):
    """
    roteiro(r1, r2, ...) troca o motor pelo MotorRoteiro e devolve ele.

    O log vai para um banco descartável: teste nenhum escreve no
    logs/ive.sqlite3 de verdade.
    """
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")

    def montar(*respostas):
        motor = MotorRoteiro(respostas)

        def escolher(nome=None, modelo=None):
            motor.escolhido = (nome, modelo)  # o que chegou da rota até aqui
            return motor

        monkeypatch.setattr(motores, "escolher", escolher)
        return motor

    return montar


@pytest.fixture
def ollama(monkeypatch, tmp_path):
    """
    ollama("qwen3:4b", ...) finge um Ollama com esses modelos baixados;
    ollama(fora=True), um desligado. Devolve a lista dos pedidos recebidos.

    Troca o transporte do httpx, e não uma função nossa: o código que fala
    com o Ollama roda inteiro, e nada sai da máquina nem por engano.
    O log vai para um banco descartável, como no roteiro.
    """
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")

    def montar(*nomes, fora=False):
        pedidos = []

        def atender(_transporte, pedido):
            pedidos.append(pedido)
            if fora:
                raise httpx.ConnectError("conexão recusada")
            return httpx.Response(200, json={"models": [{"name": n} for n in nomes]})

        monkeypatch.setattr(httpx.HTTPTransport, "handle_request", atender)
        return pedidos

    return montar


@pytest.fixture
def dados_tmp(tmp_path, monkeypatch):
    """Uma pasta de dados descartável (anexos e afins não sujam dados/)."""
    monkeypatch.setattr("ive.config.DADOS", tmp_path)
    return tmp_path


# --- ferramentas falsas --------------------------------------------------

def _registrar_falsa(nome: str, efeito: str, schema: dict, alvo=None):
    registro = SimpleNamespace(nome=nome, chamadas=[])
    registry._REGISTRO.pop(nome, None)

    @registry.ferramenta(nome=nome, descricao=f"Ferramenta de teste ({efeito}).",
                         schema=schema, efeito=efeito, alvo=alvo)
    def _falsa(**entrada):
        registro.chamadas.append(entrada)
        return {"ok": True}

    return registro


@pytest.fixture
def rascunho_falso():
    """Escreve num rascunho de mentira. `.chamadas` = o que recebeu."""
    nome = "_teste_rascunho"
    yield _registrar_falsa(
        nome, "rascunho",
        {"type": "object",
         "properties": {"caminho": {"type": "string"},
                        "enderecos": {"type": "array", "items": {"type": "string"}}},
         "required": ["caminho", "enderecos"]},
        alvo=lambda e: Alvo(chave_de_arquivo(e["caminho"]), tuple(e["enderecos"])),
    )
    registry._REGISTRO.pop(nome, None)


@pytest.fixture
def mundo_falso():
    """Age no mundo de mentira. `.chamadas` = o que recebeu."""
    nome = "_teste_mundo"
    yield _registrar_falsa(nome, "mundo", {"type": "object", "properties": {}, "required": []})
    registry._REGISTRO.pop(nome, None)
