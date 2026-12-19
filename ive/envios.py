"""
A tabela de envios do financeiro: quem recebe boleto no mês, e se está tudo certo.

Junta a aba do mês da planilha de controle com os boletos da pasta do
servidor. O boleto é achado pelo código no nome do arquivo (HC122026: a pasta
do mês não tem ano), e quem diz de que cliente ele é é o CNPJ impresso no
PDF — o nome da pasta muda de mês para mês e não prova nada.

Só lê. Nada é movido, renomeado ou gravado na pasta nem na planilha.
Quem lê é código: o modelo só escolhe a rotina e o mês.

As rotinas vêm de config.ENVIOS (um JSON por empresa, escrito por gente):

    {"rotinas": {"compensacao": {
        "descricao": "Honorários de compensação",
        "planilha": "C:/.../CONTROLE.xlsx",
        "aba": "{MES}",
        "pasta_boletos": "Z:/.../COMPENSAÇÃO",
        "codigo": "BOL HC{mm}{aaaa}",
        "colunas": {"cliente": "CLIENTE", "documento": "CNPJ",
                    "valor": "R$ BOLETO", "vencimento": "VENC", "email": "EMAIL"},
        "email": {"assunto": "Boleto {competencia}", "corpo": "Olá! Segue ..."}}}}

`email` é o texto dos rascunhos (ive/tools/rascunhos.py), e só eles o usam.
"""

import json
import os
import re
from collections import Counter
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

import openpyxl
import pdfplumber

from . import andamento, config
from . import boleto as _boleto
from .texto import MESES, ler_mes, simples

COLUNAS = ("cliente", "documento", "valor", "vencimento", "email")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

# O que impede o envio vem antes do que só pede um olhar.
_ORDEM = ("pix", "sem_boleto", "boleto_repetido", "boleto_ilegivel",
          "valor_diferente", "vencimento_diferente", "sem_email", "pronto")


def hoje() -> date:
    return date.today()


# --- configuração --------------------------------------------------------

def rotinas() -> dict:
    caminho = Path(config.ENVIOS)
    if not caminho.is_file():
        raise ValueError(
            f"Nenhuma rotina de envio configurada. Copie empresa/envios.exemplo.json "
            f"para {caminho.name} (em {caminho.parent}) e preencha.")
    return json.loads(caminho.read_text(encoding="utf-8")).get("rotinas", {})


def cardapio() -> list[dict]:
    """
    As rotinas para a barra da tela, com o pedido do mês já escrito. Clicar
    põe o texto na caixa; quem manda é a pessoa.

    Arquivo que falta ou está torto dá lista vazia: quem explica o que houve é
    a própria rotina, quando alguém a pede.
    """
    try:
        todas = rotinas().items()
    except (ValueError, OSError, AttributeError):
        return []
    mes = MESES[hoje().month - 1]
    return [{"nome": nome, "titulo": r.get("titulo") or nome.capitalize(),
             "pedido": f"Prepara os envios de {nome} de {mes}"} for nome, r in todas]


def _rotina(nome: str) -> dict:
    todas = rotinas()
    if nome not in todas:
        raise ValueError(f"Rotina '{nome}' não existe. As que existem: {', '.join(todas) or 'nenhuma'}.")
    r = todas[nome]
    faltam = [c for c in COLUNAS if c not in r.get("colunas", {})]
    if faltam:
        raise ValueError(f"A rotina '{nome}' não diz as colunas: {', '.join(faltam)}.")
    return r


# --- formatos ------------------------------------------------------------

def _reais(v: Decimal | None) -> str:
    if v is None:
        return ""
    inteiro, cent = f"{v:.2f}".split(".")
    return f"{int(inteiro):,}".replace(",", ".") + "," + cent


def _data(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else ""


def _valor(celula) -> Decimal | None:
    if isinstance(celula, (int, float)):
        return Decimal(str(round(celula, 2)))
    texto = re.sub(r"[^\d,.-]", "", str(celula or ""))
    if not texto:
        return None
    try:
        return Decimal(texto.replace(".", "").replace(",", "."))
    except InvalidOperation:
        return None


def _vencimento(celula) -> date | str | None:
    """Uma data, "PIX", ou None quando não dá para saber."""
    if isinstance(celula, datetime):
        return celula.date()
    if isinstance(celula, date):
        return celula
    texto = str(celula or "").strip()
    if "pix" in texto.lower():
        return "PIX"
    try:
        return datetime.strptime(texto, "%d/%m/%Y").date()
    except ValueError:
        return None


def _digitos(celula) -> str:
    return re.sub(r"\D", "", str(celula or ""))


# --- planilha ------------------------------------------------------------

def _clientes(r: dict, ano: str, mes: str) -> list[dict]:
    nome_mes = MESES[int(mes) - 1]
    alvo = simples(r.get("aba", "{MES}").format(MES=nome_mes, mm=mes, aaaa=ano)).strip()
    wb = openpyxl.load_workbook(r["planilha"], read_only=True, data_only=True)
    try:
        aba = next((ws for ws in wb.worksheets if simples(ws.title).strip() == alvo), None)
        if aba is None:
            raise ValueError(f"A planilha não tem a aba '{alvo.upper()}'. "
                             f"Abas: {', '.join(ws.title for ws in wb.worksheets)}.")
        linhas = list(aba.iter_rows(values_only=True))
    finally:
        wb.close()

    nomes = {k: simples(v).strip() for k, v in r["colunas"].items()}
    for i, linha in enumerate(linhas[:15]):
        achados = [simples(str(c or "")).strip() for c in linha]
        if all(n in achados for n in nomes.values()):
            idx = {k: achados.index(n) for k, n in nomes.items()}
            break
    else:
        raise ValueError(f"Não achei o cabeçalho na aba '{alvo.upper()}': "
                         f"procurei {', '.join(r['colunas'].values())}.")

    clientes = []
    for linha in linhas[i + 1:]:
        pega = lambda k: linha[idx[k]] if idx[k] < len(linha) else None  # noqa: E731
        nome = str(pega("cliente") or "").strip()
        if not nome or simples(nome).startswith("total"):
            continue
        clientes.append({
            "cliente": nome,
            "documento": _digitos(pega("documento")),
            "valor": _valor(pega("valor")),
            "vencimento": _vencimento(pega("vencimento")),
            "emails": _EMAIL.findall(str(pega("email") or "")),
        })
    return clientes


# --- boletos -------------------------------------------------------------

def _texto_pdf(caminho: Path) -> str:
    try:
        with pdfplumber.open(caminho) as pdf:
            return "\n".join(p.extract_text() or "" for p in pdf.pages)
    except Exception:  # PDF quebrado conta como ilegível, não derruba a tabela
        return ""


def _boletos(r: dict, ano: str, mes: str) -> list[dict]:
    # O nome tem que COMEÇAR pelo código ("BOL HC122026"): "BAIXA BOL ..." e
    # "NFS BOL ..." são a baixa e a nota do mesmo boleto, não o boleto.
    codigo = r["codigo"].format(mm=mes, aaaa=ano, aa=ano[2:])
    partes = r"\s+".join(re.escape(p) for p in codigo.split())
    # "HR 092022" e "HR092022" são o mesmo código: espaço opcional na virada
    # das letras para os números.
    partes = re.sub(r"(?<=[A-Za-z])(?=\d)", r"\\s*", partes)
    achar = re.compile(rf"^\s*{partes}(?!\d)", re.IGNORECASE)
    raiz = Path(r["pasta_boletos"])
    referencia = date(int(ano), int(mes), 15)
    # Primeiro a lista, depois a leitura: abrir os PDFs é o que demora, e só
    # sabendo quantos são dá para dizer "9 de 13".
    caminhos = [Path(pasta) / nome for pasta, _, arquivos in os.walk(raiz)
                for nome in arquivos
                if nome.lower().endswith(".pdf") and achar.search(nome)]
    achados = []
    for i, caminho in enumerate(caminhos):
        andamento.contar(i, len(caminhos), "boletos conferidos")
        texto = _texto_pdf(caminho)
        achados.append({
            "arquivo": str(caminho.relative_to(raiz)),
            "lido": _boleto.ler(texto, referencia),
            "documentos": _boleto.documentos(texto),
        })
    if caminhos:
        andamento.contar(len(caminhos), len(caminhos), "boletos conferidos")
    return achados


# --- a tabela ------------------------------------------------------------

def _situacao(c: dict, seus: list[dict]) -> tuple[str, str, dict | None]:
    if c["vencimento"] == "PIX":
        return "pix", "paga por PIX, sem boleto", None
    if not seus:
        return "sem_boleto", "nenhum boleto do mês com o CNPJ deste cliente", None
    if len(seus) > 1:
        return "boleto_repetido", f"{len(seus)} boletos do mês para o mesmo CNPJ", seus[0]
    b = seus[0]
    lido = b["lido"]
    if lido is None:
        return "boleto_ilegivel", "o PDF não tem linha digitável legível", b
    if c["valor"] is not None and c["valor"] != lido.valor:
        return ("valor_diferente",
                f"planilha {_reais(c['valor'])}, boleto {_reais(lido.valor)}", b)
    if isinstance(c["vencimento"], date) and c["vencimento"] != lido.vencimento:
        return ("vencimento_diferente",
                f"planilha {_data(c['vencimento'])}, boleto {_data(lido.vencimento)}", b)
    if not c["emails"]:
        return "sem_email", "sem e-mail na planilha", b
    return "pronto", "", b


def preparar(nome: str, competencia: str) -> dict:
    """A tabela do mês: uma linha por cliente da planilha, e os boletos que sobraram."""
    r = _rotina(nome)
    ano, mes = ler_mes(competencia)
    ano = ano or str(hoje().year)
    clientes = _clientes(r, ano, mes)
    boletos = _boletos(r, ano, mes)

    usados, linhas = set(), []
    for c in clientes:
        seus = [b for b in boletos if c["documento"] and c["documento"] in b["documentos"]]
        situacao, motivo, b = _situacao(c, seus)
        usados.update(id(x) for x in seus)
        lido = b["lido"] if b else None
        linhas.append({
            "cliente": c["cliente"],
            "emails": c["emails"],
            "boleto": b["arquivo"] if b else "",
            "valor": _reais(lido.valor if lido else c["valor"]),
            "vencimento": _data(lido.vencimento if lido else
                                (c["vencimento"] if isinstance(c["vencimento"], date) else None)),
            "situacao": situacao,
            "motivo": motivo,
        })
    linhas.sort(key=lambda l: _ORDEM.index(l["situacao"]))

    sobras = [{"arquivo": b["arquivo"],
               "motivo": ("nenhum cliente da planilha com o CNPJ deste boleto" if b["documentos"]
                          else "ilegível: sem CNPJ nem linha digitável no texto")}
              for b in boletos if id(b) not in usados]
    return {
        "rotina": nome,
        "competencia": f"{mes}/{ano}",
        "contagem": dict(Counter(l["situacao"] for l in linhas)),
        "linhas": linhas,
        "boletos_sem_cliente": sobras,
    }


# --- os e-mails -------------------------------------------------------------

def prontos(nome: str, competencia: str) -> tuple[str, list[dict]]:
    """(competência, as linhas sem nenhuma pendência, com o `caminho` do boleto)."""
    raiz = Path(_rotina(nome)["pasta_boletos"])
    tabela = preparar(nome, competencia)
    return tabela["competencia"], [l | {"caminho": str(raiz / l["boleto"])}
                                   for l in tabela["linhas"] if l["situacao"] == "pronto"]


def escrever_email(nome: str, competencia: str, linha: dict) -> dict:
    """{assunto, corpo} de um cliente, com o texto que a empresa configurou."""
    modelo = _rotina(nome).get("email") or {}
    if not modelo.get("assunto") or not modelo.get("corpo"):
        raise ValueError(f"A rotina '{nome}' não tem o texto do e-mail. Preencha "
                         "'email' com 'assunto' e 'corpo' em empresa/envios.json "
                         "(o exemplo está em empresa/envios.exemplo.json).")
    campos = {"cliente": linha["cliente"], "competencia": competencia,
              "valor": linha["valor"], "vencimento": linha["vencimento"]}
    try:
        return {"assunto": " ".join(modelo["assunto"].format(**campos).split()),
                "corpo": modelo["corpo"].format(**campos)}
    except (KeyError, IndexError, ValueError) as e:
        raise ValueError(f"O texto do e-mail da rotina '{nome}' usa {e}, que não existe. "
                         f"Dá para usar: {', '.join('{' + c + '}' for c in campos)}.")
