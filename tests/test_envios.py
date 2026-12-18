"""
A tabela de envios: planilha do mês + boletos da pasta, conferidos por código.

Tudo aqui é inventado: planilha e PDFs são gerados no teste. Nenhum teste
toca o servidor nem chama modelo.
"""

import json
from datetime import date, datetime

import openpyxl
import pytest

from ive import envios

CLI_A, CLI_B, CLI_C, CLI_D = ("11.111.111/0001-11", "22.222.222/0001-22",
                              "33.333.333/0001-33", "44.444.444/0001-44")
UP = "99.999.999/0001-99"   # o beneficiário aparece em todo boleto


def linha(fator: int, centavos: int) -> str:
    return f"34191.79001 01043.510047 91020.150008 1 {fator:04d}{centavos:010d}"


VENCE_20_12 = 1666   # 20/12/2026 na base nova


def escrever_pdf(caminho, texto: str) -> None:
    """Um PDF de verdade, mínimo, com o texto em linhas (Helvetica)."""
    linhas = texto.splitlines()
    corpo = "BT /F1 10 Tf 40 800 Td 12 TL " + " ".join(
        "(" + l.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ") '"
        for l in linhas) + " ET"
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        "/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(corpo)} >>\nstream\n{corpo}\nendstream",
    ]
    saida, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(saida))
        saida += f"{i} 0 obj\n{o}\nendobj\n".encode("latin-1")
    xref = len(saida)
    saida += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    saida += "".join(f"{o:010d} 00000 n \n" for o in offs).encode()
    saida += (f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\n"
              f"startxref\n{xref}\n%%EOF\n").encode()
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_bytes(saida)


def boleto_pdf(pasta, cliente, nome, doc, centavos, fator=VENCE_20_12):
    escrever_pdf(pasta / cliente / "DEZEMBRO" / nome,
                 f"Beneficiario UP {UP}\nPagador {cliente} {doc}\n{linha(fator, centavos)}")


CABECALHO = ["CLIENTE", "CNPJ", "REG. TRIB.", "R$ BOLETO", "VENC", "EMAIL"]


def planilha(caminho, linhas, aba="DEZEMBRO"):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = aba
    ws["A1"] = "TRIBUTAÇÃO MENSAL - DEZEMBRO"
    ws["A4"] = "TRIBUTAÇÃO MENSAL - DEZEMBRO"
    for c, nome in enumerate(CABECALHO, 1):
        ws.cell(5, c, nome)
    for r, l in enumerate(linhas, 6):
        for c, v in enumerate(l, 1):
            ws.cell(r, c, v)
    wb.save(caminho)


@pytest.fixture
def rotina(tmp_path, monkeypatch):
    pasta = tmp_path / "COMPENSACAO"
    plan = tmp_path / "controle.xlsx"
    cfg = tmp_path / "envios.json"
    cfg.write_text(json.dumps({"rotinas": {"compensacao": {
        "descricao": "Honorários de compensação",
        "planilha": str(plan), "aba": "{MES}", "pasta_boletos": str(pasta),
        "codigo": "BOL HC{mm}{aaaa}",
        "colunas": {"cliente": "CLIENTE", "documento": "CNPJ", "valor": "R$ BOLETO",
                    "vencimento": "VENC", "email": "EMAIL"},
    }}}), encoding="utf-8")
    monkeypatch.setattr("ive.config.ENVIOS", cfg)
    return plan, pasta


VENC = datetime(2026, 12, 20)


def por_cliente(tabela):
    return {l["cliente"]: l for l in tabela["linhas"]}


def test_cliente_com_boleto_conferido_fica_pronto(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@cliente.com"]])
    boleto_pdf(pasta, "CLIENTE A", "BOL HC122026 - CLIENTE A - DEZEMBRO.pdf", CLI_A, 124000)
    t = envios.preparar("compensacao", "dezembro de 2026")
    a = por_cliente(t)["Cliente A"]
    assert a["situacao"] == "pronto"
    assert a["valor"] == "1.240,00" and a["vencimento"] == "20/12/2026"
    assert a["emails"] == ["a@cliente.com"]
    assert a["boleto"].endswith("BOL HC122026 - CLIENTE A - DEZEMBRO.pdf")
    assert t["competencia"] == "12/2026" and t["contagem"] == {"pronto": 1}


def test_quem_confirma_o_cliente_e_o_cnpj_e_nao_o_nome_da_pasta(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"],
                    ["Cliente B", CLI_B, "LP", 500.0, VENC, "b@x.com"]])
    # A pasta diz "CLIENTE A", mas o boleto é do B.
    boleto_pdf(pasta, "CLIENTE A", "BOL HC122026 - CLIENTE A - DEZEMBRO.pdf", CLI_B, 50000)
    linhas = por_cliente(envios.preparar("compensacao", "2026-12"))
    assert linhas["Cliente B"]["situacao"] == "pronto"
    assert linhas["Cliente A"]["situacao"] == "sem_boleto"


def test_boleto_de_outro_ano_com_mesmo_mes_nao_entra(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "CLIENTE A", "BOL HC122023 - CLIENTE A - DEZEMBRO.pdf", CLI_A, 124000)
    assert por_cliente(envios.preparar("compensacao", "2026-12"))["Cliente A"]["situacao"] == "sem_boleto"


def test_cada_problema_tem_sua_situacao(rotina):
    plan, pasta = rotina
    planilha(plan, [
        ["Cliente A", CLI_A, "LP", 1240.0, VENC, None],               # sem e-mail
        ["Cliente B", CLI_B, "LP", 500.0, VENC, "b@x.com"],           # valor diferente
        ["Cliente C", CLI_C, "LP", 300.0, datetime(2026, 12, 15), "c@x.com"],  # venc. diferente
        ["Cliente D", CLI_D, "LP", 200.0, "PIX", "d@x.com"],          # paga por PIX
    ])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    boleto_pdf(pasta, "B", "BOL HC122026 - B - DEZEMBRO.pdf", CLI_B, 51000)
    boleto_pdf(pasta, "C", "BOL HC122026 - C - DEZEMBRO.pdf", CLI_C, 30000)
    linhas = por_cliente(envios.preparar("compensacao", "dezembro 2026"))
    assert {k: v["situacao"] for k, v in linhas.items()} == {
        "Cliente A": "sem_email", "Cliente B": "valor_diferente",
        "Cliente C": "vencimento_diferente", "Cliente D": "pix"}
    assert "500,00" in linhas["Cliente B"]["motivo"] and "510,00" in linhas["Cliente B"]["motivo"]


def test_baixa_e_nota_fiscal_do_mesmo_boleto_nao_sao_boleto(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL  HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    escrever_pdf(pasta / "A" / "DEZEMBRO" / "BAIXA BOL HC122026 - A.pdf", f"Pagador {CLI_A}")
    escrever_pdf(pasta / "A" / "DEZEMBRO" / "NFS BOL HC122026 - A.pdf", f"Tomador {CLI_A}")
    t = envios.preparar("compensacao", "2026-12")
    assert por_cliente(t)["Cliente A"]["situacao"] == "pronto"
    assert t["boletos_sem_cliente"] == []


def test_espaco_entre_letras_e_numeros_do_codigo_tambem_vale(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC 122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    assert por_cliente(envios.preparar("compensacao", "2026-12"))["Cliente A"]["situacao"] == "pronto"


def test_dois_boletos_do_mesmo_cliente_no_mes_pede_conferencia(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO (2).pdf", CLI_A, 124000)
    assert por_cliente(envios.preparar("compensacao", "2026-12"))["Cliente A"]["situacao"] == "boleto_repetido"


def test_boleto_que_nao_casa_com_ninguem_aparece_a_parte(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "Z", "BOL HC122026 - Z - DEZEMBRO.pdf", "55.555.555/0001-55", 9900)
    escrever_pdf(pasta / "Y" / "DEZEMBRO" / "BOL HC122026 - Y - DEZEMBRO.pdf", "escaneado")
    t = envios.preparar("compensacao", "2026-12")
    motivos = sorted(b["motivo"] for b in t["boletos_sem_cliente"])
    assert len(motivos) == 2
    assert any("nenhum cliente" in m for m in motivos)
    assert any("ilegível" in m for m in motivos)


def test_valor_em_texto_e_emails_juntos_na_celula(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A.replace(".", "").replace("/", "").replace("-", ""),
                     "LP", "R$ 1.240,00", "20/12/2026", "a@x.com; fin@x.com\nc@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    a = por_cliente(envios.preparar("compensacao", "2026-12"))["Cliente A"]
    assert a["situacao"] == "pronto"
    assert a["emails"] == ["a@x.com", "fin@x.com", "c@x.com"]


def test_valor_vazio_na_planilha_nao_vira_diferenca(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", None, None, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    a = por_cliente(envios.preparar("compensacao", "2026-12"))["Cliente A"]
    assert a["situacao"] == "pronto" and a["valor"] == "1.240,00"


def test_aba_com_acento_ou_espaco_sobrando_e_achada(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, datetime(2026, 3, 20), "a@x.com"]], aba="MARÇO ")
    t = envios.preparar("compensacao", "2026-03")
    assert por_cliente(t)["Cliente A"]["situacao"] == "sem_boleto"


def test_linhas_vazias_e_total_nao_sao_clientes(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1.0, VENC, "a@x.com"],
                    [None, None, None, None, None, None],
                    ["TOTAL", None, None, 1.0, None, None]])
    assert list(por_cliente(envios.preparar("compensacao", "2026-12"))) == ["Cliente A"]


def test_rotina_desconhecida_diz_quais_existem(rotina):
    with pytest.raises(ValueError, match="compensacao"):
        envios.preparar("contabeis", "2026-12")


def test_sem_configuracao_explica_o_que_falta(tmp_path, monkeypatch):
    monkeypatch.setattr("ive.config.ENVIOS", tmp_path / "nada.json")
    with pytest.raises(ValueError, match="envios.exemplo.json"):
        envios.preparar("compensacao", "2026-12")


def test_nada_e_gravado_na_pasta_nem_na_planilha(rotina):
    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    antes = {p: p.stat().st_mtime_ns for p in [plan, *pasta.rglob("*")]}
    envios.preparar("compensacao", "2026-12")
    assert {p: p.stat().st_mtime_ns for p in [plan, *pasta.rglob("*")]} == antes


# --- a ferramenta ----------------------------------------------------------

def test_o_modelo_pede_a_tabela_pelo_nome_da_rotina(rotina, roteiro):
    from conftest import chamadas, texto
    from ive import loop, registry

    plan, pasta = rotina
    planilha(plan, [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com"]])
    boleto_pdf(pasta, "A", "BOL HC122026 - A - DEZEMBRO.pdf", CLI_A, 124000)
    motor = roteiro(chamadas(("preparar_envios", {"rotina": "compensacao", "mes": "dezembro 2026"})),
                    texto("1 pronto."))
    assert loop.Tarefa().turno("prepara a compensação de dezembro")["status"] == "ok"
    assert "pronto" in str(motor.vistos[1]) and "1.240,00" in str(motor.vistos[1])
    assert registry.efeito("preparar_envios") == "leitura"


def test_a_ferramenta_nao_aceita_caminho_no_lugar_da_rotina(rotina):
    from ive import registry

    with pytest.raises(ValueError, match="não existe"):
        registry.executar("preparar_envios", {"rotina": "C:/Windows", "mes": "2026-12"})
