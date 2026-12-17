"""
Testes da busca no histórico: a IVE lembrando do que já passou por ela.

Cada teste usa um banco descartável. Nada aqui chama modelo.

    python -m pytest -q
"""

import pytest
from conftest import chamadas, texto

from ive import logdb, loop, registry
from ive.tools.historico import consultar_historico


@pytest.fixture
def banco(tmp_path, monkeypatch):
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")
    logdb.inicializar()


def guardar(pedido, resposta, quando="2026-08-10T09:00:00", leu=None, status="ok"):
    eid = logdb.abrir_execucao(pedido)
    if leu is not None:
        logdb.registrar_chamada(eid, "ler_planilha", {"caminho": "boletos.xlsx"}, leu)
    if status != "em_andamento":
        logdb.fechar_execucao(eid, resposta, status=status)
    with logdb._conectar() as con:
        con.execute("UPDATE execucoes SET iniciada_em=? WHERE id=?", (quando, eid))
    return eid


def pedidos(r):
    return [a["pedido"] for a in r["achados"]]


def test_acha_sem_ligar_para_acento_nem_maiuscula(banco):
    guardar("Confere a Padaria São João", "Tudo certo.")
    guardar("toca uma música", "Tocando.")
    assert pedidos(consultar_historico("padaria sao joao")) == ["Confere a Padaria São João"]


def test_acha_pelo_que_a_ferramenta_leu_e_mostra_o_trecho(banco):
    guardar("olha a planilha", "Vi 3 linhas.", leu={"amostra": [{"Cliente": "Alfa", "Valor": "320,00"}]})
    achado, = consultar_historico("alfa")["achados"]
    assert "320,00" in achado["trecho"]


def test_quem_bate_com_mais_palavras_vence_e_o_que_faltou_e_dito(banco):
    guardar("boleto da Beta", "Pago.")
    guardar("boleto da Alfa", "Vence dia 10.")
    assert pedidos(consultar_historico("o boleto da Alfa")) == ["boleto da Alfa"]
    r = consultar_historico("boleto Gama")
    assert r["palavras_nao_encontradas"] == ["gama"] and len(r["achados"]) == 2


@pytest.mark.parametrize("mes", ["2026-08", "agosto", "Agosto de 2026", "08/2026", "8"])
def test_filtra_pelo_mes_do_jeito_que_vier(banco, mes):
    guardar("boleto antigo", "a", quando="2026-07-30T10:00:00")
    guardar("boleto de agosto", "b")
    assert pedidos(consultar_historico("boleto", mes)) == ["boleto de agosto"]


def test_mes_que_nao_da_para_entender_e_erro_e_nao_busca_em_tudo(banco):
    guardar("boleto", "a")
    with pytest.raises(ValueError, match="AAAA-MM"):
        consultar_historico("boleto", "semana passada")


def test_sem_busca_traz_os_mais_recentes_primeiro(banco):
    for i in range(8):
        guardar(f"pedido {i}", "ok", quando=f"2026-08-1{i}T09:00:00")
    r = consultar_historico()
    assert pedidos(r) == [f"pedido {i}" for i in (7, 6, 5, 4, 3)]
    assert r["total"] == 8


def test_ultimas_coisas_quer_dizer_as_mais_recentes(banco):
    """Foi assim que o qwen buscou quando perguntaram "o que eu te pedi por último?"."""
    guardar("boleto da Alfa", "ok")
    assert pedidos(consultar_historico("últimas coisas")) == ["boleto da Alfa"]


def test_a_pergunta_de_agora_nao_e_lembranca(banco):
    guardar("o que eu respondi sobre a Alfa?", "", status="em_andamento")
    assert consultar_historico("alfa")["achados"] == []


def test_o_que_uma_busca_antiga_devolveu_nao_conta(banco):
    """Senão cada busca passaria a achar a busca anterior, e não o fato."""
    eid = logdb.abrir_execucao("lembra daquele cliente?")
    logdb.registrar_chamada(eid, "consultar_historico", {"busca": "alfa"}, {"achados": "Alfa"})
    logdb.fechar_execucao(eid, "Não achei.")
    assert consultar_historico("alfa")["achados"] == []


def test_mostra_o_que_a_pessoa_recusou(banco):
    eid = guardar("marca a Alfa", "Não marquei.")
    logdb.registrar_decisao(eid, "plano", "marcar a Alfa", False, "era a Beta")
    achado, = consultar_historico("marca alfa")["achados"]
    assert achado["decisoes"] == ["recusado: marcar a Alfa (era a Beta)"]


def test_resposta_enorme_nao_estoura_a_memoria_do_modelo_local(banco):
    for _ in range(5):
        guardar("relatório " + "x" * 9000, "y" * 9000, leu={"t": "relatório " + "z" * 9000})
    assert len(str(consultar_historico("relatório"))) < 8000


def test_e_leitura_e_o_modelo_usa_no_meio_da_conversa(roteiro):
    logdb.inicializar()
    guardar("boleto da Alfa", "Vence dia 10.")
    motor = roteiro(chamadas(("consultar_historico", {"busca": "alfa"})), texto("Vence dia 10."))
    assert loop.Tarefa().turno("quando vence o da Alfa?")["status"] == "ok"
    assert "Vence dia 10." in str(motor.vistos[1])
    assert registry.efeito("consultar_historico") == "leitura"
