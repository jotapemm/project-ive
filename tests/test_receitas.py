"""
Testes das receitas: a IVE guardar o que deu certo e usar de novo.

Nada aqui chama modelo. A pasta da memória é descartável (conftest).

    python -m pytest -q
"""

import json

import pytest
from conftest import chamadas, texto

from ive import config, logdb, plano, receitas, sessao
from test_sessao import _ate_terminar, _esperar


def plano_f(arquivo="clientes_agosto.xlsx", faixa="F2:F9", descricao="Marcar os conferidos de agosto"):
    return {
        "entendimento": "marcar conferido",
        "passos": [{"descricao": descricao, "ferramenta": "_teste_rascunho",
                    "alvo": arquivo, "faixa": faixa, "reversivel": True}],
        "tamanho": "2 células", "limites": [], "precisa_do_usuario": [],
    }


def escrita(arquivo="clientes_agosto.xlsx", celula="F2"):
    return "_teste_rascunho", {"caminho": arquivo, "enderecos": [celula]}


def guardadas():
    return [json.loads(p.read_text(encoding="utf-8")) for p in config.MEMORIA.rglob("*.json")]


def conversa(roteiro, respostas, falas, aprovar=True, modo="automatico"):
    """Uma sessão inteira: fala, aprova (ou não) o que perguntarem, encerra."""
    motor = roteiro(*respostas)
    s = sessao.Sessao()
    n = 0
    for fala in falas:
        s.mandar(fala)
        fim = False
        while not fim:
            novos, fim = s.eventos_desde(n, espera=5)
            for e in novos:
                n = e["n"] + 1
                if e["tipo"] == "pergunta":
                    p = e["pergunta"]
                    sim = aprovar if isinstance(aprovar, bool) else aprovar(p)
                    s.responder(p["id"], sim, modo)
        s._thread.join(5)
    s.encerrar()
    return motor


PEDIDO = "marca os conferidos de agosto na planilha de clientes"


def deu_certo(roteiro, arquivo="clientes_agosto.xlsx", pedido=PEDIDO, **k):
    return conversa(roteiro, [chamadas(("propor_plano", plano_f(arquivo, **k))),
                              chamadas(escrita(arquivo)), texto("feito")], [pedido])


# --- lacunas --------------------------------------------------------------

@pytest.mark.parametrize("de,para", [
    ("clientes_agosto.xlsx", "clientes_{mes}.xlsx"),
    ("fechamento de Março de 2026", "fechamento de {mes} de {ano}"),
    ("boletos 2026-08.csv", "boletos {periodo}.csv"),
    ("vence em 10/08/2026", "vence em {data}"),
    ("anexos/0123456789ab/nota.pdf", "nota.pdf"),
    ("CNPJ 12.345.678/0001-90", "CNPJ {cnpj}"),
    ("manda para ana@alfa.com.br", "manda para {email}"),
    ("acima de R$ 1.500,00", "acima de {valor}"),
    ("maior que 320,00", "maior que {valor}"),
    ("o maior de todos", "o maior de todos"),
    ("março e maio", "{mes} e {mes}"),
])
def test_o_que_muda_de_um_mes_para_o_outro_vira_lacuna(de, para):
    assert receitas.com_lacunas(de) == para


# --- aprender ----------------------------------------------------------------

def test_trabalho_aprovado_e_feito_vira_receita(roteiro, rascunho_falso):
    deu_certo(roteiro)
    r, = guardadas()
    assert r["acertos"] == 1 and r["erros"] == 0
    assert r["passos"] == [{"descricao": "Marcar os conferidos de {mes}",
                            "ferramenta": "_teste_rascunho",
                            "alvo": "clientes_{mes}.xlsx", "faixa": "F2:F{fim}"}]
    assert r["pedidos"] == ["marca os conferidos de {mes} na planilha de clientes"]


def test_o_mesmo_trabalho_no_mes_seguinte_cai_na_mesma_receita(roteiro, rascunho_falso):
    deu_certo(roteiro)
    deu_certo(roteiro, "clientes_setembro.xlsx", "marca os conferidos de setembro", faixa="F2:F40")
    r, = guardadas()
    assert r["acertos"] == 2 and len(r["pedidos"]) == 2


def test_outra_coluna_e_outro_trabalho(roteiro, rascunho_falso):
    deu_certo(roteiro)
    conversa(roteiro, [chamadas(("propor_plano", plano_f(faixa="D2:D9"))),
                       chamadas(escrita(celula="D2")), texto("ok")], ["preenche os e-mails"])
    assert len(guardadas()) == 2


def test_dado_de_cliente_nao_entra_na_receita(roteiro, rascunho_falso):
    deu_certo(roteiro, pedido="marca o CNPJ 12.345.678/0001-90 da ana@alfa.com de R$ 320,00",
              descricao="Marcar 12345678000190")
    tudo = json.dumps(guardadas())
    assert "{cnpj}" in tudo
    for dado in ("345", "alfa.com", "320"):
        assert dado not in tudo


def test_plano_recusado_nao_ensina(roteiro, rascunho_falso):
    conversa(roteiro, [chamadas(("propor_plano", plano_f())), texto("tá")], [PEDIDO], aprovar=False)
    assert guardadas() == []


def test_aprovado_mas_nao_feito_nao_ensina(roteiro, rascunho_falso):
    conversa(roteiro, [chamadas(("propor_plano", plano_f())), texto("pronto!")], [PEDIDO])
    assert guardadas() == []


def test_passo_recusado_nao_ensina(roteiro, rascunho_falso):
    conversa(roteiro, [chamadas(("propor_plano", plano_f())), chamadas(escrita()), texto("tá")],
             [PEDIDO], aprovar=lambda p: p["categoria"] == "plano", modo="passo_a_passo")
    assert guardadas() == []


@pytest.mark.parametrize("saida", [{"divergentes": ["F2"]}, {"parado_pelo_usuario": True}])
def test_conferencia_que_nao_bateu_nao_ensina(roteiro, rascunho_falso, monkeypatch, saida):
    from ive import registry
    monkeypatch.setitem(registry._REGISTRO["_teste_rascunho"], "func", lambda **e: saida)
    deu_certo(roteiro)
    assert guardadas() == []


def test_reclamou_depois_nao_ensina(roteiro, rascunho_falso):
    conversa(roteiro, [chamadas(("propor_plano", plano_f())), chamadas(escrita()), texto("feito"),
                       texto("desculpa")], [PEDIDO, "não, era a coluna G"])
    assert guardadas() == []


def test_corrigido_na_conversa_fica_so_o_jeito_certo(roteiro, rascunho_falso):
    conversa(roteiro,
             [chamadas(("propor_plano", plano_f())), chamadas(escrita()), texto("feito"),
              chamadas(("propor_plano", plano_f(faixa="G2:G9"))), chamadas(escrita(celula="G2")),
              texto("agora sim")],
             [PEDIDO, "não, era a coluna G"])
    r, = guardadas()
    assert r["passos"][0]["faixa"] == "G2:G{fim}"
    # o pedido original continua sendo o que chama a receita
    assert any("conferidos" in p for p in r["pedidos"])


def test_receita_que_foi_corrigida_perde_para_a_certa(roteiro, rascunho_falso):
    deu_certo(roteiro)
    conversa(roteiro,
             [chamadas(("propor_plano", plano_f())), chamadas(escrita()), texto("feito"),
              chamadas(("propor_plano", plano_f(faixa="G2:G9"))), chamadas(escrita(celula="G2")),
              texto("agora sim")],
             [PEDIDO, "não, era a coluna G"])
    assert len(guardadas()) == 2
    assert receitas.procurar(PEDIDO)["passos"][0]["faixa"] == "G2:G{fim}"


def test_falha_ao_aprender_nao_impede_de_encerrar(roteiro, rascunho_falso, monkeypatch):
    def quebra(*a, **k):
        raise OSError("disco cheio")
    monkeypatch.setattr(receitas, "_gravar", quebra)
    deu_certo(roteiro)  # não estoura


# --- o valor escrito --------------------------------------------------------

def giro_com(valores):
    P = plano.Passo
    p = plano.Plano("x", (P(1, "Marcar", "escrever_celulas", "clientes_agosto.xlsx",
                            "F2:F9", True),), "", (), ())
    celulas = [{"endereco": f"F{i}", "valor": v} for i, v in enumerate(valores, 2)]
    return receitas.Giro([PEDIDO], p, [("escrever_celulas",
                         {"caminho": "clientes_agosto.xlsx", "celulas": celulas}, {}, None)])


def test_lembra_o_que_foi_escrito_quando_e_sempre_igual():
    """Sem isto, quem marcou "OK" em agosto via "Conferido" em setembro."""
    receitas.aprender([giro_com(["OK", "OK", "OK"])])
    r = receitas.procurar(PEDIDO)
    assert r["passos"][0]["valor"] == "OK"
    assert 'escrevendo "OK"' in receitas.como_lembranca(r)


@pytest.mark.parametrize("valores", [
    ["Alfa", "Beta"],                    # muda de linha para linha: é dado
    ["Alfa"],                            # uma célula só: não dá para saber
    ["ana@alfa.com", "ana@alfa.com"],    # igual, mas é dado de cliente
    ["12345678000190", "12345678000190"],
    [320.5, 320.5],                      # número pode ser valor de alguém
])
def test_o_que_pode_ser_dado_de_cliente_nao_e_lembrado(valores):
    receitas.aprender([giro_com(valores)])
    assert "valor" not in guardadas()[0]["passos"][0]


# --- usar de novo -------------------------------------------------------------

def test_no_mes_seguinte_o_modelo_recebe_a_receita(roteiro, rascunho_falso):
    deu_certo(roteiro)
    motor = conversa(roteiro, [texto("ok")], ["marcar os conferidos de setembro dos clientes"])
    visto = str(motor.vistos[0])
    assert "clientes_{mes}.xlsx" in visto and "F2:F{fim}" in visto
    # no log fica o que a PESSOA disse, e o uso da receita aparece à parte
    e = logdb.passado()[0]
    assert e["pedido"] == "marcar os conferidos de setembro dos clientes"
    assert [c["ferramenta"] for c in e["chamadas"]] == ["(receita)"]


def test_a_lembranca_explica_que_o_cabecalho_tambem_conta(roteiro, rascunho_falso):
    """O qwen leu "8 linhas" e planejou F2:F8: o último cliente ficava de fora."""
    deu_certo(roteiro)
    visto = receitas.como_lembranca(receitas.procurar(PEDIDO))
    assert "8 linhas de dados terminam na linha 9" in visto


def test_quem_reconhece_o_trabalho_avisa_a_tela(roteiro, rascunho_falso):
    """É a piscadinha: um evento, uma vez por receita na conversa."""
    deu_certo(roteiro)
    roteiro(texto("ok"), texto("ok"))
    s = sessao.Sessao()
    for _ in range(2):
        s.mandar(PEDIDO)
        s._thread.join(5)
    assert [e["texto"] for e in s._eventos if e["tipo"] == "lembrou"] == [
        "marca os conferidos de … na planilha de clientes"]


def test_receita_nao_autoriza_nada(roteiro, rascunho_falso):
    deu_certo(roteiro)
    antes = len(rascunho_falso.chamadas)
    conversa(roteiro, [chamadas(escrita()), texto("tá")], [PEDIDO], aprovar=False)
    assert len(rascunho_falso.chamadas) == antes


@pytest.mark.parametrize("pedido", ["bom dia", "toca uma música", "quantos clientes tem?"])
def test_pedido_diferente_nao_traz_receita(roteiro, rascunho_falso, pedido):
    deu_certo(roteiro)
    assert receitas.procurar(pedido) is None


def test_arquivo_estragado_nao_derruba_a_busca(roteiro, rascunho_falso):
    deu_certo(roteiro)
    (config.MEMORIA / "receitas" / "ruim.json").write_text("{", encoding="utf-8")
    (config.MEMORIA / "receitas" / "torta.json").write_text('{"passos": 1}', encoding="utf-8")
    assert receitas.procurar(PEDIDO) is not None


def test_pedido_com_anexo_aprende_sem_o_endereco_do_anexo(roteiro, rascunho_falso, dados_tmp):
    motor = roteiro(chamadas(("propor_plano", plano_f())), chamadas(escrita()), texto("feito"))
    s = sessao.Sessao()
    s.anexar("outra.pdf", b"%PDF-1.4")
    s.mandar(PEDIDO)
    s.responder(_esperar(s, "pergunta")["pergunta"]["id"], True, "automatico")
    _ate_terminar(s)
    s.encerrar()
    assert "anexos/" in str(motor.vistos[0])
    assert guardadas()[0]["pedidos"] == ["marca os conferidos de {mes} na planilha de clientes"]
