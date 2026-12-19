"""O escritório fictício: cada problema plantado aparece, e nada nele é real."""

import re
from collections import Counter
from datetime import date
from decimal import Decimal

import openpyxl
import pytest

from ive import boleto, config, demonstracao, envios


def _valido(cnpj: str) -> bool:
    d = re.sub(r"\D", "", cnpj)
    dv = ""
    for pesos in ((5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2), (6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2)):
        r = sum(int(x) * p for x, p in zip(d[:12] + dv, pesos)) % 11
        dv += str(0 if r < 2 else 11 - r)
    return d[12:] == dv


@pytest.fixture
def escritorio(tmp_path, monkeypatch):
    def montar(hoje=date(2027, 1, 12)):
        pasta = demonstracao.montar(tmp_path / "demonstracao", hoje)
        monkeypatch.setattr("ive.config.ENVIOS", pasta / "envios.json")
        monkeypatch.setattr(envios, "hoje", lambda: hoje)
        return pasta
    return montar


def _preparar() -> dict:
    """Pelo mesmo caminho da demonstração: o pedido que o botão escreve."""
    pedido = envios.cardapio()[0]["pedido"]
    return envios.preparar("compensacao", pedido.rsplit(" de ", 1)[1])


@pytest.mark.parametrize("mes", range(1, 13))
def test_todo_mes_tem_um_problema_de_cada(escritorio, mes):
    escritorio(date(2027, mes, 3))
    t = _preparar()
    assert t["contagem"] == {
        "pronto": 6, "pix": 1, "sem_boleto": 1, "boleto_repetido": 1, "boleto_ilegivel": 1,
        "valor_diferente": 1, "vencimento_diferente": 1, "sem_email": 1}
    assert len(t["boletos_sem_cliente"]) == 1
    assert "POLO NORTE" in t["boletos_sem_cliente"][0]["arquivo"]


def test_o_valor_trocado_e_a_historia_da_demonstracao(escritorio):
    escritorio()
    linha = next(l for l in _preparar()["linhas"] if l["situacao"] == "valor_diferente")
    assert "1.180,00" in linha["motivo"] and "1.810,00" in linha["motivo"]
    assert "1.180" in demonstracao.CONVERSA  # a conversa fala do mesmo boleto


def test_boleto_na_pasta_do_vizinho_acha_o_dono_pelo_cnpj(escritorio):
    escritorio()
    pet = next(l for l in _preparar()["linhas"] if l["cliente"].startswith("Pet Shop"))
    assert pet["situacao"] == "pronto" and "AUTO ESCOLA" in pet["boleto"]


def test_refazer_no_mes_seguinte_nao_mistura_os_meses(escritorio):
    escritorio(date(2026, 12, 19))
    antes = _preparar()["contagem"]
    escritorio(date(2027, 1, 12))
    assert _preparar()["contagem"] == antes


def test_nenhum_cnpj_e_de_empresa_de_verdade(escritorio):
    pasta = escritorio()
    achados = set()
    for pdf in pasta.rglob("*.pdf"):
        texto = envios._texto_pdf(pdf)
        assert demonstracao.AVISO in texto, pdf.name
        achados |= set(re.findall(r"\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}", texto))
    ws = openpyxl.load_workbook(pasta / demonstracao.PLANILHA).active
    achados |= {c.value for c in ws["B"][3:]}
    assert len(achados) == len(demonstracao.CLIENTES) + 2  # o escritório e o ex-cliente
    assert not [c for c in achados if _valido(c)]
    assert _valido("11.222.333/0001-81")  # o conferidor sabe reconhecer um certo


def test_nenhum_email_chega_a_alguem(escritorio):
    ws = openpyxl.load_workbook(escritorio() / demonstracao.PLANILHA).active
    emails = [c.value for c in ws["F"][3:] if c.value]
    assert len(emails) == len(demonstracao.CLIENTES) - 1
    assert all(e.endswith(".example") for e in emails)
    assert Counter(emails).most_common(1)[0][1] == 1


def test_a_linha_do_boleto_se_le_mas_nao_se_paga():
    linha = demonstracao.linha_digitavel(1810.0, date(2027, 1, 20))
    assert linha.startswith("000")  # o código do banco
    lido = boleto.ler(linha, date(2027, 1, 12))
    assert lido.valor == Decimal("1810.00") and lido.vencimento == date(2027, 1, 20)


def test_planilha_aberta_no_excel_nao_impede_de_abrir(escritorio, monkeypatch):
    escritorio()

    def presa(*_):
        raise PermissionError("em uso")
    monkeypatch.setattr(demonstracao, "_escrever_planilha", presa)
    escritorio()
    assert _preparar()["contagem"]["pronto"] == 6


# --- o modo ------------------------------------------------------------------

def test_na_demonstracao_nenhuma_pasta_de_verdade_e_usada():
    # Nem a que o .env manda: é o jeito de um cliente real aparecer na tela.
    env = {"IVE_DADOS": "C:/real", "IVE_LOGS": "C:/real", "IVE_MEMORIA": "C:/real",
           "IVE_ENVIOS": "C:/real/envios.json"}
    casa = (config.RAIZ / "demonstracao").resolve()
    for nome, pasta in config.pastas(True, env).items():
        assert pasta.is_relative_to(casa), nome


def test_fora_dela_as_pastas_sao_as_de_sempre():
    normais = config.pastas(False, {})
    assert normais == {
        "DADOS": config.RAIZ / "dados", "LOGS": config.RAIZ / "logs",
        "MEMORIA": config.RAIZ / "memoria", "ENVIOS": config.RAIZ / "empresa" / "envios.json"}
    assert str(config.pastas(False, {"IVE_LOGS": "C:/outra"})["LOGS"]) == "C:\\outra"


def test_o_servidor_monta_o_escritorio_ao_abrir(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from ive.servidor import app

    casa = tmp_path / "demonstracao"
    monkeypatch.setattr("ive.config.DEMONSTRACAO", True)
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")
    monkeypatch.setattr("ive.config.ENVIOS", casa / "envios.json")
    with TestClient(app) as c:
        assert c.get("/saude").json()["demonstracao"] is True
        assert [r["titulo"] for r in c.get("/rotinas").json()] == ["Compensação"]
    assert (casa / demonstracao.PLANILHA).is_file()


def test_normalmente_o_servidor_nao_monta_nada(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from ive.servidor import app

    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")
    monkeypatch.setattr(demonstracao, "montar", lambda *_: pytest.fail("só na demonstração"))
    with TestClient(app) as c:
        assert c.get("/saude").json()["demonstracao"] is False
