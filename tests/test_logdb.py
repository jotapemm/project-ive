"""
Testes do log de auditoria. Cada teste usa um banco descartável em
tmp_path — o banco de verdade (logs/ive.sqlite3) não é tocado.

    python -m pytest -q
"""

import sqlite3

import pytest

from ive import logdb


@pytest.fixture
def banco(tmp_path, monkeypatch):
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")
    logdb.inicializar()
    return tmp_path / "teste.sqlite3"


def test_decisao_aparece_no_detalhe(banco):
    eid = logdb.abrir_execucao("marca a coluna F", sessao="abc")
    logdb.registrar_decisao(eid, "plano", "marcar F", True, "", {"passos": []})
    d = logdb.detalhe(eid)
    assert d["sessao"] == "abc"
    decisao = d["decisoes"][0]
    assert decisao["tipo"] == "plano" and decisao["aprovado"] == 1
    assert '"passos"' in decisao["dados"]  # o plano que a pessoa viu fica guardado


def test_execucao_sem_decisao_tem_lista_vazia(banco):
    eid = logdb.abrir_execucao("oi")
    assert logdb.detalhe(eid)["decisoes"] == []


def test_banco_antigo_ganha_a_coluna_sessao(tmp_path, monkeypatch):
    """Banco criado antes da fase 1 não pode quebrar ao abrir."""
    caminho = tmp_path / "antigo.sqlite3"
    with sqlite3.connect(caminho) as con:
        con.execute(
            "CREATE TABLE execucoes (id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "iniciada_em TEXT NOT NULL, encerrada_em TEXT, usuario TEXT, "
            "pedido TEXT NOT NULL, resposta TEXT, modelo TEXT, "
            "tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0, "
            "status TEXT DEFAULT 'em_andamento')"
        )
    monkeypatch.setattr("ive.config.BANCO", caminho)
    logdb.inicializar()
    eid = logdb.abrir_execucao("pedido", sessao="x")
    assert logdb.detalhe(eid)["sessao"] == "x"
