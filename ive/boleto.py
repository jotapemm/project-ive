"""
Ler um boleto sem adivinhar.

O valor e o vencimento estão escritos dentro da linha digitável (padrão
FEBRABAN): o último bloco de 14 dígitos é o fator de vencimento (4) e o
valor em centavos (10). Ler dali é conta, não leitura de tela — não depende
de onde o banco imprimiu cada coisa, e o modelo não entra.
"""

import re
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

# 5.5 5.6 5.6 1 14, com pontos e espaços opcionais.
_LINHA = re.compile(
    r"(?<!\d)\d{5}\.?\d{5}\s*\d{5}\.?\d{6}\s*\d{5}\.?\d{6}\s*\d\s*(\d{4})(\d{10})(?!\d)"
)
_CNPJ = re.compile(r"(?<!\d)\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}(?!\d)")
_CPF = re.compile(r"(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)")

# O fator chegou a 9999 em 21/02/2025 e voltou a 1000 no dia seguinte.
_BASES = (date(1997, 10, 7), date(2025, 2, 22) - timedelta(1000))


@dataclass(frozen=True)
class Boleto:
    valor: Decimal
    vencimento: date
    documentos: frozenset[str]   # CNPJs e CPFs do texto, só dígitos


def _vencimento(fator: int, referencia: date) -> date:
    """Das duas bases do fator, a que cai mais perto da data de referência."""
    datas = [b + timedelta(fator) for b in _BASES]
    return min(datas, key=lambda d: abs((d - referencia).days))


def documentos(texto: str) -> frozenset[str]:
    """CNPJs e CPFs formatados no texto, só com os dígitos."""
    return frozenset(re.sub(r"\D", "", d) for d in _CNPJ.findall(texto) + _CPF.findall(texto))


def ler(texto: str, referencia: date) -> Boleto | None:
    m = _LINHA.search(texto)
    if not m:
        return None
    return Boleto(
        valor=Decimal(int(m[2])) / 100,
        vencimento=_vencimento(int(m[1]), referencia),
        documentos=documentos(texto),
    )
