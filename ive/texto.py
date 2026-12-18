"""Comparar texto de gente: sem acento, sem maiúscula, sem palavra vazia."""

import re
import unicodedata

MESES = ("janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho",
         "agosto", "setembro", "outubro", "novembro", "dezembro")

# Palavras que aparecem em todo pedido e não dizem do que ele trata.
_VAZIAS = set("a o as os um uma de da do das dos em na no nas nos e ou que com "
              "por para pra pro sobre se eu foi me meu minha qual quando "
              "ultima ultimas ultimo ultimos recente recentes coisa coisas "
              "conversa conversas".split())


def simples(texto: str | None) -> str:
    """Minúsculas e sem acento: "São João" e "sao joao" são a mesma busca."""
    partes = unicodedata.normalize("NFD", (texto or "").lower())
    return "".join(c for c in partes if not unicodedata.combining(c))


def palavras(texto: str | None) -> list[str]:
    """As que importam, na ordem e sem repetir (dict guarda a ordem; set não)."""
    return [p for p in dict.fromkeys(re.findall(r"\w+", simples(texto)))
            if p not in _VAZIAS]


def ler_mes(mes: str) -> tuple[str, str]:
    """(ano, mês). O ano sai vazio quando não foi dito: vale qualquer um."""
    limpo = simples(mes).strip()
    ano = re.search(r"\b(20\d\d)\b", limpo)
    nome = next((i for i, m in enumerate(MESES, 1) if m in limpo), None)
    numero = re.search(r"\b(\d{1,2})\b", limpo)
    n = nome or (int(numero[1]) if numero else 0)
    if not 1 <= n <= 12:
        raise ValueError(f"Não entendi o mês '{mes}'. Use AAAA-MM, ex: '2026-08'.")
    return (ano[1] if ano else ""), f"{n:02d}"
