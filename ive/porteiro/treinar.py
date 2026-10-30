"""
Treina o porteiro — o classificador que lê o pedido ANTES do modelo de
linguagem e diz qual ferramenta ele quer.

    python -m ive.porteiro.treinar

Por que ele existe: o Claude custa token a cada pergunta e o modelo local
custa minutos. Escolher uma ferramenta num cardápio de oito, na maior
parte das vezes, não exige julgamento — é reconhecer padrão. Isso um
modelo pequeno, treinado aqui em menos de um segundo, faz de graça.

As duas escolhas abaixo foram MEDIDAS antes de entrar aqui (200 exemplos,
validação cruzada de 5 dobras):

  · Pedaços de 2 a 5 letras, e não palavras inteiras. Na média as duas
    empatam dentro da oscilação (81,0% contra 77,5%, +/- 5%). O que
    decidiu foi erro de digitação que NÃO está nos exemplos: "qnts linhas
    tem a planilia" saiu com 26% de certeza lendo palavras e 69% lendo
    pedaços. Palavra com uma letra trocada vira palavra desconhecida;
    os pedaços dela continuam quase todos lá.

  · C=10: o quanto o modelo pode confiar nos próprios exemplos. Com 1 ele
    fica cauteloso demais para tão pouco dado; 30 não ganhou nada sobre 10.
"""

import csv
import sys
from collections import Counter
from pathlib import Path

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline

AQUI = Path(__file__).resolve().parent
EXEMPLOS = AQUI / "exemplos.csv"
MODELO = AQUI / "modelo.joblib"

# Fixa o sorteio da separação treino/teste: sem isto, cada rodada mede
# numa amostra diferente e dois treinos não são comparáveis entre si.
SEMENTE = 42


def carregar() -> tuple[list[str], list[str]]:
    with open(EXEMPLOS, encoding="utf-8", newline="") as f:
        linhas = list(csv.DictReader(f))
    return [l["texto"] for l in linhas], [l["intencao"] for l in linhas]


def montar() -> Pipeline:
    """
    Duas etapas, e o Pipeline garante que elas andam sempre juntas.

    `ler` transforma texto em números: quebra em pedaços de 2 a 5 letras e
    dá mais peso aos pedaços raros. `decidir` aprende, para cada intenção,
    quanto cada pedaço vota a favor ou contra ela.

    O strip_accents faz "música" e "musica" virarem a mesma coisa antes de
    tudo — no escritório metade das pessoas digita sem acento.
    """
    return Pipeline([
        ("ler", TfidfVectorizer(
            analyzer="char_wb",
            ngram_range=(2, 5),
            strip_accents="unicode",
            lowercase=True,
            sublinear_tf=True,
        )),
        ("decidir", LogisticRegression(max_iter=3000, C=10)),
    ])


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    textos, rotulos = carregar()
    print(f"{len(textos)} exemplos em {len(set(rotulos))} intenções\n")

    # --- 1. quanto ele acerta, de verdade --------------------------------
    #
    # Validação cruzada: divide os exemplos em 5 partes, treina com 4 e
    # testa na que sobrou, 5 vezes, girando. Uma separação só, com tão
    # pouco dado, depende demais de QUAIS frases caíram no teste.
    dobras = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEMENTE)
    notas = cross_val_score(montar(), textos, rotulos, cv=dobras)
    print(f"acerto em frases que ele nunca viu: {notas.mean():.1%} "
          f"(+/- {notas.std():.1%})\n")

    # --- 2. ONDE ele erra ------------------------------------------------
    #
    # A média diz quanto; isto aqui diz o quê. É a parte que ensina: os
    # erros mostram quais intenções o modelo ainda confunde, e é ali que
    # faltam exemplos.
    tr_x, te_x, tr_y, te_y = train_test_split(
        textos, rotulos, test_size=0.2, stratify=rotulos, random_state=SEMENTE
    )
    modelo = montar().fit(tr_x, tr_y)
    previsto = modelo.predict(te_x)

    print(classification_report(te_y, previsto, zero_division=0))

    erros = [(t, c, p) for t, c, p in zip(te_x, te_y, previsto) if c != p]
    print(f"errou {len(erros)} de {len(te_x)} no teste:")
    for texto, certo, chute in erros:
        print(f"   {texto!r:44} era {certo}, achou {chute}")

    confusoes = Counter((c, p) for _, c, p in erros)
    if confusoes:
        print("\nconfusões mais comuns:")
        for (certo, chute), n in confusoes.most_common(3):
            print(f"   {n}x  {certo}  ->  {chute}")

    # --- 3. o modelo final -----------------------------------------------
    #
    # O teste acima serviu pra MEDIR. Medido, o modelo que vai pro uso é
    # treinado com TODOS os exemplos — jogar fora 20% de 200 frases seria
    # desperdiçar justamente o que mais falta aqui.
    final = montar().fit(textos, rotulos)
    joblib.dump(final, MODELO)
    print(f"\nsalvo em {MODELO.relative_to(AQUI.parent.parent)}")


if __name__ == "__main__":
    main()
