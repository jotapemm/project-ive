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
