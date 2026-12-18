"""Ferramentas de leitura de planilha. Somente leitura."""

from io import StringIO
from pathlib import Path
from typing import Optional

import pandas as pd
from openpyxl.utils import column_index_from_string, get_column_letter

from ..registry import ferramenta
from ..seguranca import caminho_seguro

LIMITE_LINHAS_AMOSTRA = 10


def _ler_csv(alvo: Path) -> pd.DataFrame:
    """
    CSV não diz como foi escrito, e o do Excel em português foge do padrão:
    separa com ; (a vírgula é do decimal) e nem sempre vem em UTF-8.
    """
    try:
        texto = alvo.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        texto = alvo.read_text(encoding="cp1252")
    cabecalho = texto.partition("\n")[0]
    separador = ";" if cabecalho.count(";") > cabecalho.count(",") else ","
    return pd.read_csv(StringIO(texto), sep=separador, dtype=str, keep_default_na=False)


def _carregar(caminho: str) -> pd.DataFrame:
    alvo = caminho_seguro(caminho)
    if alvo.suffix.lower() == ".csv":
        return _ler_csv(alvo)
    return pd.read_excel(alvo, dtype=str, keep_default_na=False)


def _achar_coluna(df: pd.DataFrame, coluna: str) -> tuple[Optional[str], bool]:
    """
    (nome da coluna, está livre?). Aceita o nome do cabeçalho ou a letra do
    Excel, porque é assim que a pessoa fala: "escreve na coluna F".

    Livre é a letra logo depois da última coluna usada. Só as 10 seguintes:
    "UF" também é letra de coluna, a 552ª, mas quem diz UF fala do nome.
    """
    if coluna in df.columns:
        return coluna, False
    limpa = str(coluna).strip()
    if limpa.isascii() and limpa.isalpha() and len(limpa) <= 2:
        i = column_index_from_string(limpa.upper()) - 1
        if i < len(df.columns):
            return df.columns[i], False
        if i < len(df.columns) + 10:
            return None, True
    return None, False


@ferramenta(
    nome="ler_planilha",
    tabela=True,
    descricao=(
        "Lê uma planilha (.xlsx ou .csv) da pasta de dados e devolve as colunas, "
        "a quantidade de linhas e uma amostra das primeiras linhas. "
        "Use SEMPRE isto antes de responder qualquer coisa sobre uma planilha — "
        "nunca suponha nomes de coluna."
    ),
    schema={
        "type": "object",
        "properties": {
            "caminho": {
                "type": "string",
                "description": "Nome do arquivo dentro da pasta de dados, ex: 'clientes_agosto.xlsx'",
            },
            "linhas": {
                "type": "integer",
                "description": f"Quantas linhas de amostra retornar (máx {LIMITE_LINHAS_AMOSTRA})",
            },
        },
        "required": ["caminho"],
    },
)
def ler_planilha(caminho: str, linhas: int = 5) -> dict:
    df = _carregar(caminho)
    linhas = max(1, min(int(linhas), LIMITE_LINHAS_AMOSTRA))
    r = {
        "arquivo": caminho,
        "total_linhas": int(len(df)),
        "colunas": list(df.columns),
        "amostra": df.head(linhas).to_dict(orient="records"),
    }
    if len(df) and not caminho.lower().endswith(".csv"):
        # Pronto, para o modelo não ter que somar o cabeçalho: com "8 linhas"
        # ele planejou escrever até a 8, e a última linha é a 9.
        r["linhas_no_excel"] = f"2 a {len(df) + 1}"
        r["primeira_coluna_livre"] = get_column_letter(len(df.columns) + 1)
    return r


@ferramenta(
    nome="inspecionar_coluna",
    descricao=(
        "Analisa uma coluna específica de uma planilha: quantos valores vazios, "
        "quantos duplicados, quantos únicos e alguns exemplos. "
        "Use para conferir integridade antes de qualquer rotina que dependa "
        "daquela coluna (e-mail, CNPJ, valor)."
    ),
    schema={
        "type": "object",
        "properties": {
            "caminho": {"type": "string", "description": "Nome do arquivo"},
            "coluna": {"type": "string", "description": "Nome exato da coluna, ou a letra dela no Excel, ex: 'F'"},
        },
        "required": ["caminho", "coluna"],
    },
)
def inspecionar_coluna(caminho: str, coluna: str) -> dict:
    df = _carregar(caminho)
    achada, livre = _achar_coluna(df, coluna)
    if livre:
        return {"coluna": coluna.strip().upper(), "livre": True,
                "aviso": "Esta coluna está vazia e sem cabeçalho. Dá para escrever nela."}
    if achada is None:
        return {
            "erro": f"Coluna '{coluna}' não existe.",
            "colunas_disponiveis": list(df.columns),
        }
    coluna = achada
    serie = df[coluna].astype(str).str.strip()
    vazios = int((serie == "").sum())
    preenchidos = serie[serie != ""]
    duplicados = preenchidos[preenchidos.duplicated(keep=False)]
    return {
        "coluna": coluna,
        "total": int(len(serie)),
        "vazios": vazios,
        "unicos": int(preenchidos.nunique()),
        "duplicados": int(len(duplicados)),
        "exemplos_duplicados": sorted(set(duplicados.tolist()))[:5],
        "exemplos": preenchidos.head(5).tolist(),
    }


@ferramenta(
    nome="filtrar_planilha",
    tabela=True,
    descricao=(
        "Filtra linhas de uma planilha onde uma coluna contém um texto. "
        "Devolve no máximo 50 linhas. Não altera o arquivo original."
    ),
    schema={
        "type": "object",
        "properties": {
            "caminho": {"type": "string", "description": "Nome do arquivo"},
            "coluna": {"type": "string", "description": "Coluna a filtrar: nome ou letra"},
            "contem": {
                "type": "string",
                "description": "Texto procurado (não diferencia maiúscula/minúscula)",
            },
        },
        "required": ["caminho", "coluna", "contem"],
    },
)
def filtrar_planilha(caminho: str, coluna: str, contem: str) -> dict:
    df = _carregar(caminho)
    achada, _ = _achar_coluna(df, coluna)
    if achada is None:
        return {
            "erro": f"Coluna '{coluna}' não existe.",
            "colunas_disponiveis": list(df.columns),
        }
    mascara = df[achada].astype(str).str.contains(contem, case=False, na=False)
    achados = df[mascara]
    return {
        "encontradas": int(len(achados)),
        "truncado": bool(len(achados) > 50),
        "linhas": achados.head(50).to_dict(orient="records"),
    }
