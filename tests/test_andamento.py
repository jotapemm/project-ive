"""
"9 de 13": a contagem que aparece na tela é do código, e nunca do modelo.
"""

import pytest
from conftest import chamadas, texto
from test_envios import CLI_A, CLI_B, VENC, boleto_pdf, planilha, rotina  # noqa: F401
from test_sessao import _ate_terminar

from ive import andamento, envios, registry, sessao


def test_sem_ninguem_ouvindo_contar_nao_faz_nada():
    andamento.contar(1, 2, "coisas")


def test_quem_ouve_recebe_e_para_de_receber_no_fim():
    ouvidos = []
    with andamento.ouvindo(lambda *a: ouvidos.append(a)):
        andamento.contar(1, 2, "coisas")
    andamento.contar(2, 2, "coisas")
    assert ouvidos == [(1, 2, "coisas")]


def test_a_tabela_de_envios_conta_os_boletos_lidos(rotina):  # noqa: F811
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"],
                    ["Cliente B", CLI_B, "LP", 500.0, VENC, "b@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A.pdf", CLI_A, 124000)
    boleto_pdf(pasta, "B", "BOL HC122026 - B.pdf", CLI_B, 50000)
    ouvidos = []
    with andamento.ouvindo(lambda *a: ouvidos.append(a)):
        envios.preparar("compensacao", "dezembro de 2026")
    assert ouvidos == [(0, 2, "boletos conferidos"), (1, 2, "boletos conferidos"),
                       (2, 2, "boletos conferidos")]


@pytest.fixture
def contadora():
    """Uma ferramenta de tabela que conta muito rápido."""
    nome = "_teste_contadora"

    @registry.ferramenta(nome=nome, descricao="x", tabela=True,
                         schema={"type": "object", "properties": {}, "required": []})
    def contar():
        for i in range(500):
            andamento.contar(i + 1, 500, "linhas")
        return {"linhas": [{"a": 1}]}
    yield nome
    registry._REGISTRO.pop(nome, None)


def test_a_sessao_nao_afoga_a_tela_e_sempre_entrega_o_ultimo(roteiro, contadora):
    roteiro(chamadas((contadora, {})), texto("pronto"))
    s = sessao.Sessao()
    s.mandar("conta")
    ev = _ate_terminar(s)
    conta = [(e["feitos"], e["total"], e["oque"]) for e in ev if e["tipo"] == "andamento"]
    assert len(conta) < 50
    assert conta[-1] == (500, 500, "linhas")


def test_so_ferramenta_de_tabela_manda_os_dados(roteiro, contadora):
    roteiro(chamadas((contadora, {}), ("listar_arquivos", {})), texto("pronto"))
    s = sessao.Sessao()
    s.mandar("conta")
    dados = [(e["nome"], e["resultado"]) for e in _ate_terminar(s) if e["tipo"] == "dados"]
    assert dados == [(contadora, {"linhas": [{"a": 1}]})]


def test_tabela_que_deu_erro_nao_vira_dados(roteiro):
    roteiro(chamadas(("ler_planilha", {"caminho": "nao_existe.xlsx"})), texto("não achei"))
    s = sessao.Sessao()
    s.mandar("lê")
    assert not [e for e in _ate_terminar(s) if e["tipo"] == "dados"]


def test_todo_evento_tem_hora(roteiro):
    import time
    roteiro(texto("oi"))
    s = sessao.Sessao()
    s.mandar("oi")
    assert all(abs(e["t"] - time.time()) < 60 for e in _ate_terminar(s))


def test_tabela_grande_vai_cortada_para_o_modelo_e_inteira_para_a_tela(roteiro):
    """Com 60 clientes a tabela não cabia no modelo local, e o pedido morria."""
    nome = "_teste_tabelona"
    tudo = [{"cliente": f"Cliente {i}", "situacao": "pronto", "motivo": "x" * 80} for i in range(300)]

    @registry.ferramenta(nome=nome, descricao="x", tabela=True,
                         schema={"type": "object", "properties": {}, "required": []})
    def tabelona():
        return {"contagem": {"pronto": 300}, "linhas": tudo}
    try:
        motor = roteiro(chamadas((nome, {})), texto("300 prontos"))
        s = sessao.Sessao()
        s.mandar("monta")
        ev = _ate_terminar(s)
    finally:
        registry._REGISTRO.pop(nome, None)
    assert [len(e["resultado"]["linhas"]) for e in ev if e["tipo"] == "dados"] == [300]
    visto = str(motor.vistos[1])
    assert "Cliente 0" in visto and "Cliente 299" not in visto
    assert len(visto) < registry.TETO_DA_TABELA + 1500
    assert "de 300" in visto and "'pronto': 300" in visto.replace('"', "'")


def test_o_corte_nunca_esconde_a_lista_curta(monkeypatch):
    """Cortada a zero, ela disse "não há boletos sem cliente". Havia um."""
    r = {"linhas": [{"cliente": f"C{i}", "motivo": "x" * 80} for i in range(60)],
         "boletos_sem_cliente": [{"arquivo": "EMPRESA QUE SAIU.pdf"}]}
    curta = registry.para_o_modelo("preparar_envios", r)
    assert curta["boletos_sem_cliente"] == r["boletos_sem_cliente"]
    assert 0 < len(curta["linhas"]) < 15 and list(curta)[:2] == list(r)


def test_tabela_pequena_vai_como_e():
    r = {"linhas": [{"a": 1}]}
    assert registry.para_o_modelo("ler_planilha", r) is r
