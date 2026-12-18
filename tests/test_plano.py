"""
Testes do plano e do contrato.

O plano chega do modelo pela ferramenta `propor_plano`; depois de aprovado,
ele vira contrato: escrita que o plano não cobre não passa calada. Tudo
aqui é Python puro — sem IA, sem Excel, sem rede.

    python -m pytest -q
"""

import pytest

from ive import plano
from ive import tools  # noqa: F401  (registra o cardápio, Excel incluso)

PLANO = plano.ler_plano({
    "entendimento": "marcar conferido na coluna F",
    "passos": [
        {"descricao": "marcar", "ferramenta": "escrever_celulas",
         "alvo": "clientes_agosto.xlsx", "faixa": "F1:F9", "reversivel": True},
        {"descricao": "música", "ferramenta": "tocar_musica",
         "alvo": "", "faixa": "", "reversivel": False},
    ],
    "tamanho": "9 células",
    "limites": [],
    "precisa_do_usuario": [],
})

F2 = {"caminho": "clientes_agosto.xlsx", "celulas": [{"endereco": "F2", "valor": "ok"}]}


def _plano_com(passo: dict) -> dict:
    completo = {"descricao": "x", "reversivel": True, **passo}
    return {"entendimento": "x", "passos": [completo], "tamanho": "x",
            "limites": [], "precisa_do_usuario": []}


def _objetos(esquema):
    """Todo objeto do esquema, por mais aninhado que esteja."""
    if isinstance(esquema, dict):
        if esquema.get("type") == "object":
            yield esquema
        for valor in esquema.values():
            yield from _objetos(valor)
    elif isinstance(esquema, list):
        for item in esquema:
            yield from _objetos(item)


# --- a ferramenta propor_plano -----------------------------------------

def test_especificacao_e_estrita():
    """O modo estrito da API exige objeto fechado e todo campo obrigatório."""
    spec = plano.especificacao()
    assert spec["name"] == "propor_plano" and spec["strict"] is True
    objetos = list(_objetos(spec["input_schema"]))
    assert len(objetos) == 3  # o plano, cada passo, cada limite
    for obj in objetos:
        assert obj["additionalProperties"] is False
        assert set(obj["required"]) == set(obj["properties"])


def test_especificacao_so_oferece_ferramentas_que_existem():
    spec = plano.especificacao()
    enum = spec["input_schema"]["properties"]["passos"]["items"]["properties"]["ferramenta"]["enum"]
    assert "escrever_celulas" in enum and "enviar_email" not in enum


# --- lendo o plano -----------------------------------------------------

def test_ler_plano_numera_os_passos():
    assert [p.numero for p in PLANO.passos] == [1, 2]


def test_plano_vira_dicionario():
    assert plano.ler_plano(_plano_com({"ferramenta": "ler_planilha", "alvo": "",
                                       "faixa": ""})).para_dict()["passos"][0]["numero"] == 1


@pytest.mark.parametrize("passo", [
    {"ferramenta": "enviar_email", "alvo": "", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "../segredo.xlsx", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "clientes_agosto.xlsx", "faixa": "F:F"},
])
def test_plano_invalido_recusado(passo):
    with pytest.raises(plano.ErroDePlano):
        plano.ler_plano(_plano_com(passo))


def test_categoria_de_limite_desconhecida_recusada():
    entrada = _plano_com({"ferramenta": "ler_planilha", "alvo": "", "faixa": ""})
    entrada["limites"] = [{"o_que": "ouvir áudio", "categoria": "preguica"}]
    with pytest.raises(plano.ErroDePlano):
        plano.ler_plano(entrada)


def test_erro_de_plano_diz_o_que_corrigir():
    with pytest.raises(plano.ErroDePlano) as e:
        plano.ler_plano(_plano_com({"ferramenta": "enviar_email", "alvo": "", "faixa": ""}))
    assert "enviar_email" in str(e.value)


# --- faixa de células --------------------------------------------------

@pytest.mark.parametrize("endereco,faixa,esperado", [
    ("F2", "", True),
    ("F2", "F2:F9", True),
    ("F9", "F2:F9", True),
    ("F10", "F2:F9", False),
    ("G2", "F2:F9", False),
    ("B5", "A1:C10", True),
    ("AA1", "Z1:AB1", True),
    ("F2", "F2", True),
    ("F3", "F2", False),
    ("", "F2:F9", False),
])
def test_dentro_da_faixa(endereco, faixa, esperado):
    assert plano.dentro_da_faixa(endereco, faixa) is esperado


# --- o contrato --------------------------------------------------------

def test_leitura_e_livre():
    assert plano.classificar(None, None, set(), "ler_planilha", {}) == ("livre", None)


def test_rascunho_sem_plano_e_fora_do_plano():
    assert plano.classificar(None, None, set(), "escrever_celulas", F2) == ("fora_do_plano", None)


def test_automatico_libera_o_que_o_plano_cobre():
    assert (plano.classificar(PLANO, "automatico", set(), "escrever_celulas", F2)
            == ("livre", PLANO.passos[0]))


def test_passo_a_passo_pergunta_o_passo_uma_vez():
    assert (plano.classificar(PLANO, "passo_a_passo", set(), "escrever_celulas", F2)
            == ("passo", PLANO.passos[0]))
    assert (plano.classificar(PLANO, "passo_a_passo", {1}, "escrever_celulas", F2)
            == ("livre", PLANO.passos[0]))


def test_um_endereco_fora_da_faixa_tira_a_chamada_inteira():
    meio = {"caminho": "clientes_agosto.xlsx", "celulas": [
        {"endereco": "F2", "valor": "ok"}, {"endereco": "G2", "valor": "ok"}]}
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", meio)[0] == "fora_do_plano"


def test_outro_arquivo_e_fora_do_plano():
    outro = {**F2, "caminho": "clientes_setembro.xlsx"}
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", outro)[0] == "fora_do_plano"


def test_o_rascunho_conta_como_a_original():
    pelo_rascunho = {**F2, "caminho": "clientes_agosto (rascunho IVE).xlsx"}
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", pelo_rascunho)[0] == "livre"


def test_mundo_pergunta_sempre_mesmo_no_plano():
    veredito, passo = plano.classificar(PLANO, "automatico", {1, 2}, "tocar_musica", {})
    assert veredito == "mundo" and passo == PLANO.passos[1]


def test_chamada_malformada_e_fora_do_plano():
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", {}) == ("fora_do_plano", None)


# --- qual passo está andando ---------------------------------------------

def test_passo_de_diz_o_numero_da_estacao():
    p = plano.ler_plano({
        "entendimento": "x", "tamanho": "x", "limites": [], "precisa_do_usuario": [],
        "passos": [
            {"descricao": "ler", "ferramenta": "ler_planilha", "alvo": "clientes_agosto.xlsx",
             "faixa": "", "reversivel": True},
            {"descricao": "ler outra", "ferramenta": "ler_planilha", "alvo": "clientes_julho.xlsx",
             "faixa": "", "reversivel": True},
            {"descricao": "marcar", "ferramenta": "escrever_celulas", "alvo": "clientes_agosto.xlsx",
             "faixa": "F1:F9", "reversivel": True},
        ],
    })
    assert plano.passo_de(p, "ler_planilha", {"caminho": "clientes_julho.xlsx"}) == 2
    assert plano.passo_de(p, "escrever_celulas", F2) == 3
    # escrita que o plano não cobre não acende estação nenhuma
    fora = {"caminho": "clientes_agosto.xlsx", "celulas": [{"endereco": "G2", "valor": "x"}]}
    assert plano.passo_de(p, "escrever_celulas", fora) is None
    assert plano.passo_de(p, "listar_arquivos", {}) is None
    assert plano.passo_de(None, "ler_planilha", {}) is None


def test_passo_de_aguenta_entrada_torta():
    assert plano.passo_de(PLANO, "escrever_celulas", {}) is None
    assert plano.passo_de(PLANO, "tocar_musica", {}) == 2
