"""
Suporte da iPEX: abrir, consertar e apagar o que a IVE guardou de uma empresa.

    python -m ive.memoria listar
    python -m ive.memoria ver <código>
    python -m ive.memoria apagar <código>
    python -m ive.memoria esquecer "<cliente ou CNPJ>"

É linha de comando de propósito: fica fora da tela do usuário e fora do
cardápio, então o modelo não tem como chamar. Feche a IVE antes de esquecer
alguém: conversa aberta ainda tem o nome na memória e grava de novo.
"""

import argparse
import re
import sys
from pathlib import Path
from typing import Callable, Optional

from . import logdb, receitas
from .texto import simples


def _arquivos() -> list[Path]:
    return sorted(receitas._pasta().glob("*.json"))


def _escolher(codigo: str) -> Optional[Path]:
    """
    A receita que começa com este código. Sai da lista do que existe, e nunca
    de um caminho montado com o que foi digitado: "../" não leva a lugar nenhum.
    """
    achadas = [p for p in _arquivos() if codigo and p.stem.startswith(codigo)]
    if len(achadas) == 1:
        return achadas[0]
    print("Nenhuma receita com esse código." if not achadas
          else "Mais de uma receita começa assim. Digite mais letras.")
    return None


def _linha(caminho: Path) -> str:
    r = receitas._ler(caminho)
    if r is None:
        return f"  {caminho.stem}  (ilegível)"
    pedido = r["pedidos"][-1] if r["pedidos"] else "(sem pedido)"
    return f"  {caminho.stem}  {r['acertos']} certo(s), {r['erros']} erro(s)  {pedido[:80]}"


def _confirmar() -> bool:
    print("\nIsto não tem volta.")
    try:
        return input("Digite APAGAR para confirmar: ").strip() == "APAGAR"
    except EOFError:  # rodando sem ninguém no teclado
        return False


def listar() -> int:
    arquivos = _arquivos()
    print(f"{len(arquivos)} receita(s):" if arquivos else "Nenhuma receita guardada.")
    for p in arquivos:
        print(_linha(p))
    print(f"\n{len(logdb.tudo())} pedido(s) no histórico.")
    return 0


def ver(codigo: str) -> int:
    caminho = _escolher(codigo)
    if caminho is None:
        return 1
    print(caminho.read_text(encoding="utf-8", errors="replace"))
    print(f"\nPara corrigir, edite o arquivo:\n{caminho}")
    return 0


def apagar(codigo: str) -> int:
    caminho = _escolher(codigo)
    if caminho is None:
        return 1
    print("Vou apagar:\n" + _linha(caminho))
    if not _confirmar():
        print("Nada foi apagado.")
        return 1
    caminho.unlink()
    print("Apagada.")
    return 0


def _que_cita(termo: str) -> Optional[Callable[[str], bool]]:
    """Uma função que diz se um texto cita o termo. None se ele for curto demais."""
    limpo = simples(termo).strip()
    digitos = re.sub(r"\D", "", limpo)
    if digitos and not re.search(r"[a-z]", limpo):
        if len(digitos) < 8:
            return None
        # CNPJ com ou sem ponto, barra e traço é o mesmo CNPJ.
        padrao = r"(?<!\d)" + r"[.\-/\s]*".join(digitos) + r"(?!\d)"
    else:
        palavras = re.findall(r"[^\W_]+", limpo)
        if len("".join(palavras)) < 3:
            return None
        # Palavra inteira: "ana" não pode levar junto tudo que diz "semana".
        # [^\W_] e não \w, porque para o \w o _ de "boleto_ana" é letra.
        padrao = r"(?<![^\W_])" + r"[\W_]+".join(palavras) + r"(?![^\W_])"
    regra = re.compile(padrao)
    # No log a quebra de linha virou os dois caracteres \ e n, e o "n" colaria
    # no nome seguinte.
    return lambda texto: bool(regra.search(re.sub(r"\\+[nrt]", " ", simples(texto))))


def esquecer(termo: str) -> int:
    cita = _que_cita(termo)
    if cita is None:
        print("Use um nome com 3 letras ou mais, ou um documento com 8 números ou mais.")
        return 1

    pedidos = logdb.tudo()
    citados = [p for p in pedidos if cita(p["texto"])]
    # A conversa inteira sai: "e o CNPJ dele?" não diz o nome, mas a resposta
    # é dado do mesmo cliente.
    sessoes = {p["sessao"] for p in citados if p["sessao"]}
    ids = {p["id"] for p in citados}
    fora = [p for p in pedidos if p["id"] in ids or p["sessao"] in sessoes]
    # Pelo texto cru, para pegar também a receita que ficou ilegível.
    velhas = [a for a in _arquivos()
              if cita(a.read_text(encoding="utf-8", errors="replace"))]

    if not fora and not velhas:
        print(f"Nada guardado cita '{termo}'.")
        return 0

    print(f"Vou apagar {len(fora)} pedido(s) do histórico:")
    for p in fora:
        print(f"  {p['iniciada_em'][:16].replace('T', ' ')}  {p['pedido'][:80]}")
    print(f"e {len(velhas)} receita(s):")
    for a in velhas:
        print(_linha(a))
    print("\nOs arquivos da pasta de dados e as cópias de segurança (OneDrive, "
          "backup) NÃO são apagados por aqui.\nA IVE precisa estar fechada.")
    if not _confirmar():
        print("Nada foi apagado.")
        return 1

    logdb.apagar([p["id"] for p in fora])
    for a in velhas:
        a.unlink()
    print("Apagado.")
    return 0


def main(argv: Optional[list[str]] = None) -> int:
    p = argparse.ArgumentParser(prog="python -m ive.memoria",
                                description="Suporte: o que a IVE guardou desta empresa.")
    sub = p.add_subparsers(dest="comando", required=True)
    sub.add_parser("listar", help="as receitas e o tamanho do histórico")
    sub.add_parser("ver", help="uma receita inteira").add_argument("alvo", metavar="código")
    sub.add_parser("apagar", help="uma receita").add_argument("alvo", metavar="código")
    sub.add_parser("esquecer", help="tudo o que cita um cliente (LGPD)"
                   ).add_argument("alvo", metavar="cliente")
    args = p.parse_args(argv)

    logdb.inicializar()
    if args.comando == "listar":
        return listar()
    return {"ver": ver, "apagar": apagar, "esquecer": esquecer}[args.comando](args.alvo)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # o console do Windows nem sempre é
    sys.exit(main())
