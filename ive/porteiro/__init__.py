"""
O porteiro: diz qual intenção um pedido tem, sem modelo de linguagem.

    from ive import porteiro
    porteiro.classificar("toca the beach")      # ("musica", 0.91)

Devolve a intenção E a certeza. A certeza é a metade importante: o
desenho é deixar o porteiro resolver sozinho só o que ele tiver certeza,
e mandar o resto para o modelo de linguagem — que custa token ou minutos,
mas lida com o que o porteiro nunca viu.

Ele diz O QUÊ, não COM QUÊ: sabe que "toca the beach" é música, mas não
extrai "the beach". Extrair argumento continua sendo trabalho do modelo
de linguagem, ou de uma regra simples quando o formato for previsível.

Ligado em um lugar só, por enquanto: decidir se um pedido é conversa
(ive/conversa.py). Treinar: python -m ive.porteiro.treinar
"""

from functools import lru_cache
from pathlib import Path

_MODELO = Path(__file__).resolve().parent / "modelo.joblib"
_EXEMPLOS = _MODELO.with_name("exemplos.csv")


class PorteiroNaoTreinado(Exception):
    pass


@lru_cache(maxsize=1)
def _modelo():
    """
    Carrega uma vez e guarda. Num processo que fica de pé (o servidor), um
    treino novo só vale depois de reiniciar.

    O joblib usa pickle por baixo, e carregar pickle EXECUTA código. Isto
    só é seguro porque o arquivo nasce aqui, pelo treinar.py. Nunca
    carregue um modelo.joblib que veio de fora.
    """
    import joblib

    if not _MODELO.is_file():
        raise PorteiroNaoTreinado(
            "O porteiro ainda não foi treinado. Rode, na pasta do projeto:\n"
            "  python -m ive.porteiro.treinar"
        )
    # O modelo não vai pro git, e os exemplos vão: um `git pull` traz intenção
    # nova e deixa aqui um porteiro que não a conhece. Ele erraria com
    # convicção — melhor ficar quieto, e o pedido segue como tarefa.
    if _EXEMPLOS.stat().st_mtime > _MODELO.stat().st_mtime:
        raise PorteiroNaoTreinado(
            "Os exemplos do porteiro mudaram depois do treino. Rode de novo:\n"
            "  python -m ive.porteiro.treinar"
        )
    return joblib.load(_MODELO)


def chances(texto: str) -> dict[str, float]:
    """A chance de cada intenção. Serve para somar várias: "é alguma conversa?"."""
    modelo = _modelo()
    return {str(c): float(p) for c, p in zip(modelo.classes_, modelo.predict_proba([texto])[0])}


def classificar(texto: str) -> tuple[str, float]:
    modelo = _modelo()
    chances = modelo.predict_proba([texto])[0]
    melhor = int(chances.argmax())
    return str(modelo.classes_[melhor]), float(chances[melhor])
