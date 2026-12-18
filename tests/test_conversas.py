"""
As conversas antigas e as rotinas da empresa, do jeito que a barra mostra.
"""

import json

import pytest
from conftest import chamadas, texto
from fastapi.testclient import TestClient
from test_andamento import contadora  # noqa: F401
from test_sessao import _ate_terminar, _esperar, PLANO_F

from ive import logdb, sessao
from ive.servidor import app


@pytest.fixture
def cliente():
    with TestClient(app) as c:
        yield c


def _conversar(*pedidos):
    s = sessao.Sessao()
    for p in pedidos:
        n = len(s._eventos)
        s.mandar(p)
        _ate_terminar(s, desde=n)
    return s


def test_uma_linha_por_conversa_da_mais_nova_para_a_mais_velha(cliente, roteiro):
    roteiro(texto("1"), texto("2"), texto("3"))
    a, b = _conversar("primeira", "continua"), _conversar("segunda")
    lista = cliente.get("/conversas").json()
    assert [(c["sessao"], c["titulo"], c["turnos"]) for c in lista] == [
        (b.id, "segunda", 1), (a.id, "primeira", 2)]
    assert lista[0]["quando"]


def test_execucao_avulsa_nao_e_conversa(cliente, roteiro):
    roteiro()
    logdb.inicializar()
    logdb.abrir_execucao("pelo terminal")
    assert cliente.get("/conversas").json() == []


def test_o_titulo_e_o_que_a_pessoa_escreveu_sem_a_lista_de_anexos(cliente, roteiro, dados_tmp):
    roteiro(texto("ok"))
    s = sessao.Sessao()
    s.anexar("nota.txt", b"x")
    s.mandar("lê isso")
    _ate_terminar(s)
    assert cliente.get("/conversas").json()[0]["titulo"] == "lê isso"
    assert cliente.get(f"/conversas/{s.id}").json()["turnos"][0]["pedido"] == "lê isso"


def test_a_conversa_volta_com_chamadas_e_decisoes_na_ordem(cliente, roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), texto("não fiz"))
    s = sessao.Sessao()
    s.mandar("marca")
    s.responder(_esperar(s, "pergunta")["pergunta"]["id"], False, motivo="coluna errada")
    _ate_terminar(s)
    t = cliente.get(f"/conversas/{s.id}").json()["turnos"][0]
    assert t["resposta"] == "não fiz" and t["status"] == "ok"
    assert [c["ferramenta"] for c in t["chamadas"]] == ["propor_plano"]
    assert t["decisoes"][0]["motivo"] == "coluna errada"
    assert json.loads(t["decisoes"][0]["dados"])["passos"]


def test_tabela_grande_vai_inteira_para_o_registro(cliente, roteiro, monkeypatch, contadora):  # noqa: F811
    """Cortada em 4 mil letras, a conversa antiga abriria sem a tabela."""
    from ive import registry
    grande = {"linhas": [{"cliente": f"Cliente {i}", "valor": "1,00"} for i in range(400)]}
    monkeypatch.setitem(registry._REGISTRO[contadora], "func", lambda: grande)
    roteiro(chamadas((contadora, {})), texto("ok"))
    s = _conversar("conta")
    saida = cliente.get(f"/conversas/{s.id}").json()["turnos"][0]["chamadas"][0]["saida"]
    assert json.loads(saida) == grande


def test_conversa_que_nao_existe(cliente, roteiro):
    roteiro()
    assert cliente.get("/conversas/nada").status_code == 404


# --- rotinas ---------------------------------------------------------------

def test_rotinas_com_o_pedido_pronto_para_o_mes(cliente, tmp_path, monkeypatch):
    cfg = tmp_path / "envios.json"
    cfg.write_text(json.dumps({"rotinas": {
        "compensacao": {"titulo": "Compensação", "descricao": "Honorários"},
        "restituicao": {},
    }}), encoding="utf-8")
    monkeypatch.setattr("ive.config.ENVIOS", cfg)
    monkeypatch.setattr("ive.envios.hoje", lambda: __import__("datetime").date(2026, 12, 18))
    assert cliente.get("/rotinas").json() == [
        {"nome": "compensacao", "titulo": "Compensação",
         "pedido": "Prepara os envios de compensacao de dezembro"},
        {"nome": "restituicao", "titulo": "Restituicao",
         "pedido": "Prepara os envios de restituicao de dezembro"},
    ]


@pytest.mark.parametrize("conteudo", [None, "{", '{"rotinas": []}'])
def test_sem_rotina_ou_com_o_arquivo_torto_a_lista_vem_vazia(cliente, tmp_path, monkeypatch, conteudo):
    cfg = tmp_path / "envios.json"
    if conteudo is not None:
        cfg.write_text(conteudo, encoding="utf-8")
    monkeypatch.setattr("ive.config.ENVIOS", cfg)
    assert cliente.get("/rotinas").json() == []
