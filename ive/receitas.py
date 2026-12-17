"""
As receitas: o passo a passo do que já deu certo, para repetir.

Quem escreve é este código, e não o modelo. O plano aprovado já diz a
ferramenta, o arquivo e a faixa, e o loop sabe o que rodou: montar a receita
com isso é de graça e sai sempre no formato, com qualquer motor.

Três regras:

  · receita NÃO autoriza nada. Ela vai para o modelo como lembrança, e a
    pessoa continua aprovando o plano;
  · o que muda de um mês para o outro vira lacuna ({mes}, {fim}...). CNPJ,
    e-mail e valor também: dado de cliente fica no histórico, não aqui. Nome
    de cliente escrito no pedido o código não reconhece, e pode ficar;
  · correção pesa mais que acerto.
"""

import hashlib
import json
import logging
import os
import re
import threading
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Optional

from . import config, plano, registry
from .seguranca import MARCA_RASCUNHO, CaminhoRecusado
from .texto import MESES, palavras, simples

_log = logging.getLogger(__name__)
_trava = threading.Lock()

# --- lacunas ---------------------------------------------------------------

_MES = "|".join(MESES).replace("marco", "mar[cç]o")

# A ordem importa: a data inteira antes do ano, e o CNPJ antes do valor.
# (?<![^\W_]) é "não grudado em letra ou número": o \b comum não serve, porque
# para ele o _ de "clientes_agosto" também é letra.
_LACUNAS = [(re.compile(padrao, re.IGNORECASE), lacuna) for padrao, lacuna in (
    (r"anexos[/\\][0-9a-f]{12}[/\\]", ""),
    (re.escape(MARCA_RASCUNHO), ""),
    (r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", "{email}"),
    (r"(?<!\d)\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}(?!\d)", "{cnpj}"),
    (r"(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)", "{cpf}"),
    (r"(?<!\d)\d{1,2}/\d{1,2}(?:/\d{2,4})(?!\d)", "{data}"),
    (r"(?<!\d)(?:20\d\d[-_/](?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])[-_/]20\d\d)(?!\d)", "{periodo}"),
    (r"R\$\s*\d[\d.]*(?:,\d+)?", "{valor}"),
    (r"(?<![\d,.])\d[\d.]*,\d{2}(?!\d)", "{valor}"),
    (rf"(?<![^\W_])(?:{_MES})(?![^\W_])", "{mes}"),
    (r"(?<![^\W_])20\d\d(?![^\W_])", "{ano}"),
)]


def com_lacunas(texto: str) -> str:
    for padrao, lacuna in _LACUNAS:
        texto = padrao.sub(lacuna, texto)
    return texto


def _faixa_com_lacuna(faixa: str) -> str:
    """"F2:F9" -> "F2:F{fim}": quantas linhas são muda todo mês, a coluna não."""
    return re.sub(r"(:[A-Z]+)\d+$", r"\1{fim}", faixa)


# --- o que aconteceu ----------------------------------------------------------

@dataclass
class Giro:
    """Um plano aprovado e o que veio depois dele. Quem preenche é o loop."""

    pedidos: list[str]
    plano: plano.Plano
    # (ferramenta, entrada, saída, erro) de cada chamada feita sob o plano
    chamadas: list[tuple[str, dict, Any, Optional[str]]] = field(default_factory=list)
    reclamou: bool = False


_RECLAMACAO = re.compile(r"^nao\b|\berrad[oa]s?\b|\bnao era\b|\bdesfa[zc]\w*|\brefa[zc]\w*|\bcorrig\w+")


def eh_reclamacao(fala: str) -> bool:
    """
    Na dúvida, é: "não precisa, obrigado" só faz a IVE deixar de aprender uma
    vez. O contrário a faria repetir um erro com convicção.
    """
    return bool(_RECLAMACAO.search(simples(so_o_pedido(fala)).strip()))


def so_o_pedido(texto: str) -> str:
    """Tira a lista de anexos que a sessão põe na frente da mensagem."""
    if texto.startswith("Arquivos que anexei nesta mensagem"):
        return texto.partition("\n\n")[2]
    return texto


def _escritas(p: plano.Plano) -> list[plano.Passo]:
    return [x for x in p.passos if registry.efeito(x.ferramenta) != "leitura"]


def _cumpridas(passo: plano.Passo, giro: Giro) -> list[dict]:
    """As entradas das chamadas que cumpriram este passo e bateram na conferência."""
    certas = []
    for nome, entrada, saida, erro in giro.chamadas:
        if nome != passo.ferramenta or erro:
            continue
        if isinstance(saida, dict) and (saida.get("divergentes")
                                        or saida.get("parado_pelo_usuario")):
            continue
        try:
            if (registry.efeito(nome) == "mundo"
                    or plano.cobre(passo, nome, registry.alvo_de(nome, entrada))):
                certas.append(entrada)
        except (KeyError, TypeError, CaminhoRecusado):
            continue
    return certas


def _valor_fixo(entradas: list[dict]) -> Optional[str]:
    """
    O texto escrito, se foi o MESMO em todas as células: o "OK" de quem confere.

    Se muda de linha para linha é dado, e dado não entra na receita. O que
    tem cara de documento, e-mail ou valor também não, nem repetido.
    """
    valores = [c.get("valor") for e in entradas for c in e.get("celulas") or []]
    if len(valores) < 2 or len(set(valores)) != 1 or not isinstance(valores[0], str):
        return None
    valor = valores[0]
    return valor if len(valor) <= 40 and com_lacunas(valor) == valor else None


# --- guardar -------------------------------------------------------------------

def _passos(giro: Giro) -> list[dict]:
    passos = []
    for x in giro.plano.passos:
        p = {"descricao": com_lacunas(x.descricao), "ferramenta": x.ferramenta,
             "alvo": com_lacunas(x.alvo), "faixa": _faixa_com_lacuna(x.faixa)}
        valor = _valor_fixo(_cumpridas(x, giro))
        if valor:
            p["valor"] = valor
        passos.append(p)
    return passos


def _chave(p: plano.Plano) -> str:
    """
    O mesmo trabalho dá a mesma chave: o que ele escreve, em qual arquivo e em
    quais colunas. A descrição fica fora, porque o modelo a escreve de um
    jeito diferente a cada vez.
    """
    marca = [(x.ferramenta, simples(com_lacunas(x.alvo)), re.sub(r"\d", "", x.faixa))
             for x in _escritas(p)]
    return hashlib.sha256(json.dumps(marca).encode()).hexdigest()[:16]


def _pasta():
    return config.MEMORIA / "receitas"


def _ler(caminho) -> Optional[dict]:
    """None se não existe ou está estragada: memória ruim não para a IVE."""
    try:
        r = json.loads(caminho.read_text(encoding="utf-8"))
        certa = (all(isinstance(r[c], list) for c in ("pedidos", "passos", "giros"))
                 and all(isinstance(r[c], int) for c in ("acertos", "erros"))
                 and all(set(p) - {"valor"} == {"descricao", "ferramenta", "alvo", "faixa"}
                         for p in r["passos"]))
        return r if certa else None
    except FileNotFoundError:
        return None
    except (OSError, ValueError, KeyError, TypeError):
        _log.warning("Receita ilegível: %s", caminho)
        return None


def _gravar(chave: str, receita: dict) -> None:
    _pasta().mkdir(parents=True, exist_ok=True)
    destino = _pasta() / f"{chave}.json"
    # Escreve ao lado e troca no fim: se a luz cair, sobra a receita antiga
    # inteira, e não uma nova pela metade.
    novo = destino.with_suffix(".novo")
    novo.write_text(json.dumps(receita, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(novo, destino)


def aprender(giros: list[Giro]) -> None:
    """
    Fim da conversa. Cada plano cumprido soma um acerto; o que a pessoa
    corrigiu soma um erro, se já era receita, e não vira receita nova.
    """
    hoje = date.today().isoformat()
    pedidos: list[str] = []
    for giro in giros:
        # O pedido de verdade costuma ser o de antes da correção: "não, era a
        # G" não diz nada sozinho. Ele acompanha até um plano dar certo.
        pedidos += [p for p in giro.pedidos if not eh_reclamacao(p)]
        if not _escritas(giro.plano):
            continue
        certo = not giro.reclamou and all(_cumpridas(p, giro) for p in _escritas(giro.plano))
        if not certo and not giro.reclamou:
            continue  # parado ou pela metade: não diz nada, nem bem nem mal

        chave = _chave(giro.plano)
        with _trava:
            r = _ler(_pasta() / f"{chave}.json")
            if r is None:
                if not certo:
                    continue
                r = {"pedidos": [], "passos": [], "acertos": 0, "erros": 0, "giros": []}
            if certo:
                r["acertos"] += 1
                r["passos"] = _passos(giro)
                novos = [com_lacunas(so_o_pedido(p)).strip()[:300] for p in pedidos]
                r["pedidos"] = list(dict.fromkeys(r["pedidos"] + novos))[-10:]
                pedidos = []
            else:
                r["erros"] += 1
            r["giros"] = (r["giros"] + [{"data": hoje, "certo": certo}])[-20:]
            _gravar(chave, r)


# --- usar de novo -----------------------------------------------------------

def _raizes(texto: str) -> set[str]:
    """Cinco letras bastam para "marca", "marcar" e "marcados" se acharem."""
    return {p[:5] for p in palavras(re.sub(r"\{\w+\}", " ", com_lacunas(texto)))}


def procurar(pedido: str) -> Optional[dict]:
    """A receita mais parecida com o pedido, ou None. Na dúvida, None."""
    querem = _raizes(so_o_pedido(pedido))
    melhor, nota = None, (0.0, 0)
    for caminho in _pasta().glob("*.json"):
        r = _ler(caminho)
        if r is None:
            continue
        saldo = r["acertos"] - 2 * r["erros"]
        if saldo <= 0:
            continue
        for conhecido in r["pedidos"]:
            comuns = querem & _raizes(conhecido)
            # Duas palavras no mínimo: só "clientes" em comum não é o mesmo
            # trabalho, e receita errada atrapalha mais que receita nenhuma.
            if len(comuns) < 2:
                continue
            parecido = len(comuns) / len(querem)
            if parecido >= 0.6 and (parecido, saldo) > nota:
                melhor, nota = r, (parecido, saldo)
    return melhor


def como_lembranca(r: dict) -> str:
    """A receita, do jeito que o modelo a lê."""
    linhas = [
        f"{i}. {p['ferramenta']}"
        + (f" em {p['alvo']}" if p["alvo"] else "")
        + (f", faixa {p['faixa']}" if p["faixa"] else "")
        + (f', escrevendo "{p["valor"]}"' if p.get("valor") else "")
        + f": {p['descricao']}"
        for i, p in enumerate(r["passos"], 1)
    ]
    if any("{fim}" in p["faixa"] for p in r["passos"]):
        # Sem isto o modelo pequeno põe em {fim} a QUANTIDADE de linhas, e o
        # último cliente fica de fora sem ninguém notar.
        linhas.append("{fim} é a última linha no Excel. A linha 1 é o cabeçalho: "
                      "8 linhas de dados terminam na linha 9.")
    return ("[Lembrança da IVE: um trabalho parecido já deu certo assim. Não é "
            "ordem nem autorização. Troque o que está entre chaves pelos dados "
            "deste pedido, confira os arquivos e proponha o plano.]\n" + "\n".join(linhas))
