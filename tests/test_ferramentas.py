"""
Testes das ferramentas. Rodam SEM chamar a API — as ferramentas são
Python puro, sem IA dentro. Essa é justamente a ideia.

    python -m pytest -q
"""

import pytest

from ive import registry
from ive.seguranca import CaminhoRecusado, caminho_seguro
from ive.tools import arquivos, planilha  # noqa: F401

PLANILHA = "clientes_agosto.xlsx"


# --- jaula de caminhos -------------------------------------------------

@pytest.mark.parametrize("malicioso", [
    "../../../etc/passwd",
    "../.env",
    "/etc/hosts",
    "C:/Windows/System32/config/SAM",
    "",
])
def test_caminho_fora_da_jaula_recusado(malicioso):
    with pytest.raises(CaminhoRecusado):
        caminho_seguro(malicioso)


def test_extensao_nao_permitida_recusada():
    with pytest.raises(CaminhoRecusado):
        caminho_seguro("script.exe", deve_existir=False)


def test_caminho_valido_aceito():
    assert caminho_seguro(PLANILHA).name == PLANILHA


# --- ferramentas -------------------------------------------------------

def test_ler_planilha_traz_colunas_e_total():
    r = planilha.ler_planilha(PLANILHA)
    assert r["total_linhas"] == 8
    assert "E-mail" in r["colunas"]
    assert len(r["amostra"]) == 5


def test_amostra_respeita_teto():
    assert len(planilha.ler_planilha(PLANILHA, linhas=999)["amostra"]) <= 10


def test_inspecionar_coluna_detecta_vazio_e_duplicado():
    r = planilha.inspecionar_coluna(PLANILHA, "E-mail")
    assert r["vazios"] == 1        # Epsilon Consultoria sem e-mail
    assert r["duplicados"] == 2    # Beta e Zeta com o mesmo e-mail


def test_coluna_inexistente_devolve_erro_util():
    r = planilha.inspecionar_coluna(PLANILHA, "Email")  # sem hífen
    assert "erro" in r
    assert "E-mail" in r["colunas_disponiveis"]


def test_coluna_pela_letra_do_excel():
    """A pessoa diz "coluna C". O qwen respondeu que ela não existia."""
    r = planilha.inspecionar_coluna(PLANILHA, "c")
    assert r["coluna"] == "E-mail" and r["vazios"] == 1
    assert planilha.filtrar_planilha(PLANILHA, "A", "ltda")["encontradas"] == 2


def test_coluna_livre_nao_e_erro():
    r = planilha.inspecionar_coluna(PLANILHA, "F")
    assert "erro" not in r and r["livre"] is True


@pytest.mark.parametrize("nome", ["UF", "NF", "CPF"])
def test_nome_curto_que_nao_existe_continua_sendo_erro(nome):
    """São letras de coluna válidas, mas lá longe: aqui é nome, e falta."""
    assert "erro" in planilha.inspecionar_coluna(PLANILHA, nome)


def test_ler_planilha_diz_onde_os_dados_terminam():
    r = planilha.ler_planilha(PLANILHA)
    assert r["total_linhas"] == 8 and r["linhas_no_excel"] == "2 a 9"
    assert r["primeira_coluna_livre"] == "F"


def test_filtrar_planilha():
    r = planilha.filtrar_planilha(PLANILHA, "Cliente", "ltda")
    assert r["encontradas"] == 2  # Alfa Comercio Ltda, Zeta Alimentos Ltda


@pytest.mark.parametrize("codificacao", ["cp1252", "utf-8", "utf-8-sig"])
def test_csv_do_excel_brasileiro(dados_tmp, codificacao):
    """Aqui o Excel separa com ; e guarda a vírgula para o decimal. Lido com
    vírgula, "Padaria;10,50" virava só "50", sem erro nenhum."""
    (dados_tmp / "caixa.csv").write_text("Cliente;Preço\nPadaria São João;10,50\n",
                                         encoding=codificacao)
    r = planilha.ler_planilha("caixa.csv")
    assert r["colunas"] == ["Cliente", "Preço"]
    assert r["amostra"] == [{"Cliente": "Padaria São João", "Preço": "10,50"}]


def test_csv_separado_por_virgula_continua_igual(dados_tmp):
    (dados_tmp / "a.csv").write_text('Cliente,Obs\n"Silva, Ana",a;b\n', encoding="utf-8")
    assert planilha.ler_planilha("a.csv")["amostra"] == [{"Cliente": "Silva, Ana", "Obs": "a;b"}]


def test_listar_arquivos_enxerga_a_planilha():
    nomes = [a["nome"] for a in arquivos.listar_arquivos()["arquivos"]]
    assert PLANILHA in nomes


# --- registro ----------------------------------------------------------
# As únicas ferramentas que mexem no mundo. Acrescentar uma aqui é uma
# DECISÃO consciente, não um detalhe de implementação: toda escrita passa
# pelo portão de aprovação, e a interface escolhe o que fica liberado sem
# perguntar (ver ESCRITAS_LIBERADAS em ui/src/api.ts).
ESCRITAS_CONHECIDAS = {"criar_rascunhos", "escrever_celulas", "tocar_musica"}

def test_so_essas_ferramentas_escrevem():
    achadas = {n for n in registry.listar() if registry.eh_escrita(n)}
    assert achadas == ESCRITAS_CONHECIDAS


# --- níveis de efeito ----------------------------------------------------
# Escrever deixou de ser sim/não. 'rascunho' cabe na aprovação de um plano;
# 'mundo' pede confirmação uma por uma, sempre. Ver ive/registry.py.

SCHEMA_VAZIO = {"type": "object", "properties": {}, "required": []}


def test_efeito_invalido_recusado():
    with pytest.raises(ValueError):
        registry.ferramenta(nome="_x", descricao="x", schema=SCHEMA_VAZIO,
                            efeito="escrita")(lambda: None)
    assert "_x" not in registry.listar()


def test_rascunho_sem_alvo_recusado():
    """Sem alvo, o contrato do plano não tem o que conferir: recusa."""
    with pytest.raises(ValueError):
        registry.ferramenta(nome="_y", descricao="y", schema=SCHEMA_VAZIO,
                            efeito="rascunho")(lambda: None)
    assert "_y" not in registry.listar()


def test_niveis_conhecidos():
    assert registry.efeito("ler_planilha") == "leitura"
    assert registry.efeito("tocar_musica") == "mundo"


def test_descricao_avisa_o_modelo_do_efeito():
    specs = {s["name"]: s for s in registry.especificacao_para_api()}
    assert specs["tocar_musica"]["description"].startswith("[mundo] ")
    assert not specs["ler_planilha"]["description"].startswith("[")


def test_ferramenta_fora_do_cardapio_e_bloqueada():
    with pytest.raises(registry.FerramentaDesconhecida):
        registry.executar("enviar_email", {"para": "alguem@exemplo.com"})


# --- excel ao vivo -----------------------------------------------------
# Nenhum destes abre o Excel: o que se prova aqui é o que acontece ANTES
# dele — a recusa do lote ruim e a chave que o contrato do plano compara.

import threading  # noqa: E402
from types import SimpleNamespace  # noqa: E402

from ive import config, seguranca  # noqa: E402
from ive.tools import excel  # noqa: E402


@pytest.mark.parametrize("ruim", ["A:A", "A1:XFD1048576", "Plan2!A1", "F0", "F2\n", ""])
def test_endereco_fora_do_formato_recusado(ruim, dados_tmp):
    # Pasta de dados descartável: no dados/ de verdade o rascunho pode já
    # existir (a IVE nunca apaga um), e o teste mentiria em vermelho.
    (dados_tmp / PLANILHA).write_bytes(b"")
    with pytest.raises(excel.ErroExcel):
        excel.escrever_celulas(PLANILHA, [{"endereco": ruim, "valor": "x"}])
    # recusou ANTES de abrir o Excel: nem o rascunho chegou a ser criado
    assert not (dados_tmp / "clientes_agosto (rascunho IVE).xlsx").exists()


def test_texto_vai_como_texto_e_numero_como_numero():
    assert excel._literal("=1+1") == "'=1+1"
    assert excel._literal("01234567000189") == "'01234567000189"
    assert excel._literal(1500) == 1500


@pytest.mark.parametrize("escrito", [
    "clientes_agosto.xlsx",
    "./Clientes_Agosto.xlsx",
    "clientes_agosto (rascunho IVE).xlsx",
])
def test_mesmo_arquivo_escrito_de_jeitos_diferentes(escrito):
    """O plano diz um nome, o modelo escreve outro: é o mesmo arquivo."""
    assert seguranca.chave_de_arquivo(escrito) == "clientes_agosto.xlsx"


def test_arquivo_diferente_tem_outra_chave():
    assert (seguranca.chave_de_arquivo("clientes_setembro.xlsx")
            != seguranca.chave_de_arquivo("clientes_agosto.xlsx"))


def test_chave_de_arquivo_respeita_a_jaula():
    with pytest.raises(CaminhoRecusado):
        seguranca.chave_de_arquivo("../segredo.xlsx")


def test_alvo_do_excel():
    a = registry.alvo_de("escrever_celulas", {
        "caminho": "clientes_agosto.xlsx",
        "celulas": [{"endereco": "f2", "valor": "ok"}],
    })
    assert a == registry.Alvo("clientes_agosto.xlsx", ("F2",))


class _CelulaFalsa:
    value = None

    def select(self):
        pass


class _AbaFalsa:
    def __init__(self):
        self.celulas: dict = {}

    def activate(self):
        pass

    def range(self, endereco):
        return self.celulas.setdefault(endereco, _CelulaFalsa())


def test_parar_durante_a_abertura_do_excel_vale(monkeypatch):
    # A pessoa aperta PARAR enquanto o Excel ainda está abrindo (uns 6 s na
    # primeira vez). O freio tem que segurar o lote inteiro: a ferramenta
    # não pode soltá-lo por conta própria depois de abrir.
    monkeypatch.setattr(excel, "_parar", threading.Event())  # freio limpo, só deste teste
    monkeypatch.setattr(config, "EXCEL_RITMO", 0)
    aba = _AbaFalsa()

    def abrir_lento(caminho):
        excel.parar()
        return SimpleNamespace(sheets=[aba]), "x (rascunho IVE).xlsx", "já estava desligado"

    monkeypatch.setattr(excel, "_abrir_rascunho", abrir_lento)
    r = excel.escrever_celulas(PLANILHA, [{"endereco": "F2", "valor": "ok"},
                                          {"endereco": "F3", "valor": "ok"}])
    assert r["escritas"] == 0 and r["parado_pelo_usuario"] is True
    assert all(c.value is None for c in aba.celulas.values())


def test_toda_ferramenta_tem_schema_valido():
    for spec in registry.especificacao_para_api():
        assert spec["description"].strip()
        assert spec["input_schema"]["type"] == "object"
        assert "properties" in spec["input_schema"]
