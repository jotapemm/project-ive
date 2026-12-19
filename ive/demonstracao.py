"""
O escritório fictício, para mostrar a iVE sem mostrar cliente de ninguém.

    python -m ive.demonstracao          monta a pasta e diz o que tem nela

Com IVE_DEMONSTRACAO=1 o servidor monta isto sozinho ao abrir, e TODAS as
pastas dele passam a ser demonstracao/ (ver config.pastas): as conversas, a
memória e as rotinas de verdade nem são lidas. Trocar só a planilha não
bastaria, porque a barra lateral lista as conversas antigas.

Nada aqui pode ser confundido com coisa real:

    CNPJ    com o dígito verificador errado de propósito. Um certo poderia
            ser de uma empresa de verdade.
    e-mail  em .example, terminação reservada que nunca existe (RFC 2606)
    boleto  do banco 000, que não existe, e sem código de barras

Os problemas são plantados, um de cada, para a tabela ter o que mostrar.
"""

import json
import logging
from datetime import date, datetime
from pathlib import Path

import openpyxl
from openpyxl.styles import Font, PatternFill

from . import config
from .boleto import _BASES
from .texto import MESES

_log = logging.getLogger(__name__)

PLANILHA = "CONTROLE - FINANCEIRO (DEMONSTRAÇÃO).xlsx"
AVISO = "DEMONSTRAÇÃO - DOCUMENTO FICTÍCIO - NÃO PAGAR"
ESCRITORIO = "Escritório Modelo Contabilidade"
DIA = 20  # o vencimento de todo mundo

# (cliente, regime, reais na planilha, o que foi plantado)
CLIENTES = (
    ("Padaria do Porto", "SN", 480.00, ""),
    ("Oficina Três Irmãos", "SN", 520.00, ""),
    ("Clínica Bem Viver", "LP", 1350.00, ""),
    ("Mercadinho Boa Vista", "SN", 640.00, ""),
    ("Pet Shop Focinho Feliz", "SN", 450.00, "pasta_errada"),
    ("Auto Escola Rota Certa", "LP", 890.00, ""),
    ("Restaurante Sabor da Serra", "SN", 1180.00, "valor_diferente"),
    ("Floricultura Jardim Azul", "SN", 390.00, "vencimento_diferente"),
    ("Academia Corpo em Dia", "SN", 720.00, "sem_email"),
    ("Gráfica Ponto Final", "LP", 980.00, "sem_boleto"),
    ("Transportadora Vale Verde", "LP", 2150.00, "boleto_repetido"),
    ("Papelaria Dois Pontos", "SN", 410.00, "boleto_ilegivel"),
    ("Salão Espelho Meu", "SN", 350.00, "pix"),
)
EX_CLIENTE = "Sorveteria Polo Norte"  # saiu da planilha, e o boleto ficou na pasta
TROCADO = 1810.00                     # o 1.180,00 digitado com dois números trocados

CONVERSA = """\
[09:12] Marina (Restaurante Sabor da Serra): bom dia! o boleto desse mês veio com valor diferente do combinado
[09:13] Marina (Restaurante Sabor da Serra): não era 1.180?
[09:20] Escritório: Bom dia, Marina! Vou conferir e já te retorno.
[09:21] Marina (Restaurante Sabor da Serra): obrigada. preciso disso até quinta pq vou viajar
[09:24] Marina (Restaurante Sabor da Serra): e me manda junto a guia do mês passado? a do simples
[09:40] Escritório: Mando sim.
[11:02] Marina (Restaurante Sabor da Serra): ah, e contratei uma pessoa nova pra cozinha, começa dia 5. o que vcs precisam de mim?
"""


def cnpj(n: int) -> str:
    """O n-ésimo CNPJ fictício: formato certo, dígito verificador errado."""
    base = f"{n:08d}0001"
    dv = ""
    for pesos in ((5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2), (6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2)):
        resto = sum(int(d) * p for d, p in zip(base + dv, pesos)) % 11
        dv += str(0 if resto < 2 else 11 - resto)
    errado = f"{(int(dv) + 11) % 100:02d}"
    return f"{base[:2]}.{base[2:5]}.{base[5:8]}/{base[8:]}-{errado}"


def _reais(v: float) -> str:
    return f"{v:,.2f}".replace(",", "x").replace(".", ",").replace("x", ".")


def _email(cliente: str) -> str:
    from .texto import simples
    return f"financeiro@{simples(cliente).replace(' ', '')}.example"


# --- o PDF -----------------------------------------------------------------

def _pdf(desenho: str) -> bytes:
    """Um PDF de uma página, escrito à mão: uma dependência a menos."""
    corpo = desenho.encode("cp1252")
    fonte = "<< /Type /Font /Subtype /Type1 /BaseFont /{} /Encoding /WinAnsiEncoding >>"
    objetos = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 420] /Contents 6 0 R "
        b"/Resources << /Font << /N 4 0 R /B 5 0 R >> >> >>",
        fonte.format("Helvetica").encode(),
        fonte.format("Helvetica-Bold").encode(),
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(corpo), corpo),
    ]
    saida, lugares = b"%PDF-1.4\n", []
    for i, o in enumerate(objetos, 1):
        lugares.append(len(saida))
        saida += b"%d 0 obj\n%s\nendobj\n" % (i, o)
    tabela = len(saida)
    saida += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1)
    saida += b"".join(b"%010d 00000 n \n" % x for x in lugares)
    return saida + (b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n"
                    % (len(objetos) + 1, tabela))


def linha_digitavel(reais: float, vence: date) -> str:
    """No formato que a iVE lê (ver boleto.py), e do banco 000: ninguém paga."""
    fator = (vence - _BASES[1]).days
    return f"00000.00000 00000.000000 00000.000000 0 {fator:04d}{round(reais * 100):010d}"


def boleto(cliente: str, documento: str, reais: float, vence: date, legivel: bool = True) -> bytes:
    partes = []

    def texto(x, y, t, tamanho=10, fonte="N", cinza=0.0):
        t = t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        partes.append(f"{cinza} g BT /{fonte} {tamanho} Tf {x} {y} Td ({t}) Tj ET")

    def campo(x, y, largura, rotulo, valor, fonte="N"):
        partes.append(f"0.7 G 0.6 w {x} {y} {largura} 34 re S")
        texto(x + 6, y + 23, rotulo, 7, cinza=0.45)
        texto(x + 6, y + 8, valor, 10, fonte)

    partes.append("0.93 g 30 380 535 22 re f")
    texto(150, 387, AVISO, 10, "B", 0.35)
    texto(30, 350, "000-0", 15, "B")
    texto(90, 350, linha_digitavel(reais, vence) if legivel
          else "(linha digitável ilegível: boleto escaneado)", 11, "B" if legivel else "N")
    campo(30, 300, 375, "Beneficiário", f"{ESCRITORIO}   CNPJ {cnpj(900)}")
    campo(405, 300, 160, "Vencimento", f"{vence:%d/%m/%Y}", "B")
    campo(30, 266, 375, "Pagador", f"{cliente}   CNPJ {documento}")
    campo(405, 266, 160, "Valor do documento", f"R$ {_reais(reais)}", "B")
    campo(30, 232, 535, "Referente a", "Honorários contábeis do mês")
    texto(30, 205, "Boleto inventado para demonstrar a iVE. O banco 000 não existe, e o código de",
          8, cinza=0.45)
    texto(30, 194, "barras foi deixado de fora de propósito.", 8, cinza=0.45)
    return _pdf("\n".join(partes))


# --- a pasta -----------------------------------------------------------------

def _escrever_planilha(caminho: Path, mes: str, vence: date) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = mes
    ws["A1"] = f"CONTROLE DE HONORÁRIOS - {mes} (dados fictícios)"
    ws["A1"].font = Font(bold=True, size=13)
    titulos = ("CLIENTE", "CNPJ", "REG. TRIB.", "R$ BOLETO", "VENC", "EMAIL")
    ws.append([])
    ws.append(titulos)
    for celula in ws[3]:
        celula.font = Font(bold=True, color="FFFFFF")
        celula.fill = PatternFill("solid", fgColor="3B2A78")
    for n, (cliente, regime, reais, plantado) in enumerate(CLIENTES, 1):
        ws.append([
            cliente, cnpj(n), regime, reais,
            "PIX" if plantado == "pix" else datetime(vence.year, vence.month, vence.day),
            None if plantado == "sem_email" else _email(cliente),
        ])
        ws.cell(ws.max_row, 4).number_format = "#,##0.00"
        ws.cell(ws.max_row, 5).number_format = "dd/mm/yyyy"
    for coluna, largura in zip("ABCDEF", (32, 22, 12, 13, 13, 48)):
        ws.column_dimensions[coluna].width = largura
    ws.freeze_panes = "A4"
    wb.save(caminho)


def montar(pasta: Path, hoje: date) -> Path:
    """Monta (ou refaz) o escritório no mês de `hoje`. Devolve a pasta."""
    mes = MESES[hoje.month - 1].replace("marco", "março").upper()
    codigo = f"BOL HC{hoje:%m%Y}"
    vence = date(hoje.year, hoje.month, DIA)
    boletos = pasta / "BOLETOS"
    (pasta / "dados").mkdir(parents=True, exist_ok=True)

    def gravar(onde: str, cliente: str, conteudo: bytes, sufixo: str = "") -> None:
        destino = boletos / onde.upper() / mes
        destino.mkdir(parents=True, exist_ok=True)
        (destino / f"{codigo} - {cliente.upper()} - {mes}{sufixo}.pdf").write_bytes(conteudo)

    for n, (cliente, _, reais, plantado) in enumerate(CLIENTES, 1):
        if plantado in ("pix", "sem_boleto"):
            continue
        pdf = boleto(
            cliente, cnpj(n),
            TROCADO if plantado == "valor_diferente" else reais,
            vence.replace(day=DIA - 5) if plantado == "vencimento_diferente" else vence,
            legivel=plantado != "boleto_ilegivel")
        # Guardado na pasta do vizinho: quem diz de quem ele é é o CNPJ.
        gravar("Auto Escola Rota Certa" if plantado == "pasta_errada" else cliente, cliente, pdf)
        if plantado == "boleto_repetido":
            gravar(cliente, cliente, pdf, " (2)")
    gravar(EX_CLIENTE, EX_CLIENTE, boleto(EX_CLIENTE, cnpj(800), 300.00, vence))

    (pasta / "dados" / "conversa com a Marina.txt").write_text(CONVERSA, encoding="utf-8")
    (pasta / "envios.json").write_text(json.dumps({"rotinas": {"compensacao": {
        "titulo": "Compensação",
        "descricao": "Honorários do mês do escritório fictício",
        "planilha": str(pasta / PLANILHA),
        "aba": "{MES}",
        "pasta_boletos": str(boletos),
        "codigo": "BOL HC{mm}{aaaa}",
        "colunas": {"cliente": "CLIENTE", "documento": "CNPJ", "valor": "R$ BOLETO",
                    "vencimento": "VENC", "email": "EMAIL"},
    }}}, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        _escrever_planilha(pasta / PLANILHA, mes, vence)
    except PermissionError:
        # Aberta no Excel. Se já for a deste mês, a demonstração segue com ela.
        _log.warning("A planilha da demonstração está aberta no Excel: ficou como estava.")
    return pasta


def main() -> None:
    pasta = montar(config.RAIZ / "demonstracao", date.today())
    print(f"Escritório fictício pronto em {pasta}\n"
          f"Abra com:  npm run demonstracao --prefix app\n"
          f"O roteiro da visita está em docs/demonstracao.md")


if __name__ == "__main__":
    main()
