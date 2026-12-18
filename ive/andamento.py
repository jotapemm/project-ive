"""
"9 de 13", contado por quem está fazendo.

Uma ferramenta demorada chama contar() enquanto trabalha, sem saber quem está
olhando: pode ser a tela, pode ser ninguém. Quem quer ouvir abre ouvindo()
em volta da execução, e é o loop que faz isso.

Só conta o que sabe contar. Ferramenta que não sabe o total não chama nada, e
a tela mostra o tempo correndo. Porcentagem inventada, nunca.
"""

from contextlib import contextmanager
from contextvars import ContextVar
from typing import Callable, Iterator, Optional

Ouvinte = Callable[[int, int, str], None]

# ContextVar, e não uma global: duas conversas rodam em threads diferentes, e
# a contagem de uma não pode aparecer na outra.
_ouvinte: ContextVar[Optional[Ouvinte]] = ContextVar("ouvinte", default=None)


def contar(feitos: int, total: int, oque: str) -> None:
    """oque: no plural e já no passado, como se lê na tela: "boletos conferidos"."""
    ouvir = _ouvinte.get()
    if ouvir is not None:
        ouvir(feitos, total, oque)


@contextmanager
def ouvindo(ouvir: Ouvinte) -> Iterator[None]:
    ficha = _ouvinte.set(ouvir)
    try:
        yield
    finally:
        _ouvinte.reset(ficha)
