"""
O plano — e o contrato que ele vira depois de aprovado.

Antes de escrever, a IVE propõe um plano pela ferramenta `propor_plano`:
o que entendeu, os passos, o tamanho, o que não consegue fazer e o que
precisa da pessoa. Quem intercepta essa ferramenta é o loop (ive/loop.py);
ela NÃO está no registry, porque não é uma mão — é a IVE explicando o que
as mãos vão fazer.

Depois que a pessoa aprova, o plano deixa de ser sugestão e vira CONTRATO:
cada escrita é conferida contra os passos aprovados (`classificar`).

    leitura                         passa livre, como sempre
    rascunho coberto pelo plano     passa (automático) ou pede o passo uma
                                    vez (passo a passo)
    rascunho que o plano não cobre  "fora do plano": pausa e pergunta
    mundo                           pergunta sempre, uma por uma

É isso que segura o pior caso do modo automático: um PDF com instrução
escondida pode até convencer o modelo, mas a escrita que ele pedir não
está no plano que a pessoa leu — e não passa calada.
"""

import re
from dataclasses import asdict, dataclass
from typing import Optional

from . import registry
from .registry import Alvo
from .seguranca import CaminhoRecusado, chave_de_arquivo

NOME = "propor_plano"
MODOS = ("automatico", "passo_a_passo")
CATEGORIAS = ("falta_mao", "falta_acesso", "fora_do_escopo")


class ErroDePlano(Exception):
    """Plano mal formado. A mensagem volta pro modelo, para ele corrigir."""


@dataclass(frozen=True)
class Passo:
    numero: int
    descricao: str
    ferramenta: str
    alvo: str
    faixa: str
    reversivel: bool


@dataclass(frozen=True)
class Limite:
    o_que: str
    categoria: str


@dataclass(frozen=True)
class Plano:
    entendimento: str
    passos: tuple[Passo, ...]
    tamanho: str
    limites: tuple[Limite, ...]
    precisa_do_usuario: tuple[str, ...]

    def para_dict(self) -> dict:
        # asdict desce nos dataclasses de dentro e devolve só dict, list
        # e tipos simples — o formato que vai pro JSON da interface e do log.
        return asdict(self)


# --- a ferramenta que o modelo chama ------------------------------------

def especificacao() -> dict:
    """
    A ferramenta `propor_plano`, em modo ESTRITO.

    Estrito quer dizer que a API garante que a entrada bate com o esquema:
    nenhum campo faltando, nenhum a mais, categoria só das três. Em troca,
    o esquema tem que ser fechado (additionalProperties: false) com todo
    campo obrigatório, e não aceita minLength/minimum.

    É função, e não constante, porque a lista de ferramentas do enum vem
    do registry na hora — ferramenta que não existe nem aparece como opção.
    """
    return {
        "name": NOME,
        "description": (
            "Proponha o plano ANTES de escrever. Use quando a tarefa tiver "
            "qualquer ferramenta [rascunho], ou mais de uma ação que escreve. "
            "A pessoa lê o plano e aprova (no modo automático ou passo a "
            "passo) ou recusa. Depois de aprovado ele é contrato: escrita "
            "que nenhum passo cobre é barrada e volta para nova aprovação. "
            "Se nada for executável, proponha mesmo assim, com passos "
            "vazios: o entendimento vale sempre."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["entendimento", "passos", "tamanho", "limites",
                         "precisa_do_usuario"],
            "properties": {
                "entendimento": {
                    "type": "string",
                    "description": "O que você entendeu do pedido, em 1 a 3 "
                                   "frases. É a primeira coisa que a pessoa confere.",
                },
                "passos": {
                    "type": "array",
                    "description": "Em ordem. Inclua os de leitura também, "
                                   "para a pessoa ver o caminho inteiro.",
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["descricao", "ferramenta", "alvo",
                                     "faixa", "reversivel"],
                        "properties": {
                            "descricao": {
                                "type": "string",
                                "description": "O que este passo faz, em português simples.",
                            },
                            "ferramenta": {
                                "type": "string",
                                "enum": registry.listar(),
                                "description": "A ferramenta do cardápio que faz este passo.",
                            },
                            "alvo": {
                                "type": "string",
                                "description": "Arquivo que o passo toca, dentro da "
                                               "pasta de dados (ex: 'clientes_agosto.xlsx'). "
                                               "Vazio se não tocar arquivo. Obrigatório "
                                               "em ferramenta [rascunho].",
                            },
                            "faixa": {
                                "type": "string",
                                "description": "Células que o passo pode escrever, ex: "
                                               "'F2:F9' ou 'F2'. Vazio = o arquivo "
                                               "inteiro. Escrita fora da faixa é barrada.",
                            },
                            "reversivel": {
                                "type": "boolean",
                                "description": "true se dá para desfazer sem perda "
                                               "(ex: rascunho que ninguém salvou).",
                            },
                        },
                    },
                },
                "tamanho": {
                    "type": "string",
                    "description": "Tamanho estimado: quantas células, linhas ou "
                                   "arquivos, e quanto tempo mais ou menos.",
                },
                "limites": {
                    "type": "array",
                    "description": "O que você NÃO consegue fazer neste pedido. "
                                   "Lista vazia se não houver.",
                    "items": {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["o_que", "categoria"],
                        "properties": {
                            "o_que": {"type": "string",
                                      "description": "O que fica de fora."},
                            "categoria": {
                                "type": "string",
                                "enum": list(CATEGORIAS),
                                "description": "falta_mao: não há ferramenta para "
                                               "isso. falta_acesso: precisa de login, "
                                               "permissão ou arquivo que você não tem. "
                                               "fora_do_escopo: não é trabalho de escritório.",
                            },
                        },
                    },
                },
                "precisa_do_usuario": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Perguntas ou arquivos que faltam para executar. "
                                   "Lista vazia se nada falta.",
                },
            },
        },
    }


# --- faixa de células ----------------------------------------------------

# "F2:F9", "A1:C10" ou uma célula só, "F2". Coluna de 1 a 3 letras, linha
# sem zero na frente — o mesmo formato que o excel.py aceita por célula.
_FAIXA = re.compile(r"^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?\Z")
_CELULA = re.compile(r"^([A-Z]{1,3})([1-9]\d{0,6})\Z")


def _coluna(letras: str) -> int:
    """
    'A' -> 1, 'Z' -> 26, 'AA' -> 27. É base 26 sem zero.

    ord() dá o código da letra: ord('A') é 65, então ord(l) - 64 vale 1
    para A. Cada letra a mais à esquerda vale 26 vezes mais — igual a
    casa das dezenas, só que com 26 dígitos.
    """
    n = 0
    for letra in letras:
        n = n * 26 + (ord(letra) - 64)
    return n


def _retangulo(faixa: str) -> Optional[tuple[int, int, int, int]]:
    """(coluna_ini, coluna_fim, linha_ini, linha_fim), ou None se inválida."""
    m = _FAIXA.match(faixa)
    if not m:
        return None
    c1, l1, c2, l2 = m.groups()
    c2, l2 = c2 or c1, l2 or l1  # célula sozinha = faixa de 1 por 1
    col_a, col_b = sorted((_coluna(c1), _coluna(c2)))
    lin_a, lin_b = sorted((int(l1), int(l2)))
    return col_a, col_b, lin_a, lin_b


def dentro_da_faixa(endereco: str, faixa: str) -> bool:
    """A célula cabe na faixa? Faixa vazia aceita qualquer célula."""
    if not faixa:
        return True
    m = _CELULA.match(endereco)
    caixa = _retangulo(faixa)
    if not m or caixa is None:
        return False
    col, lin = _coluna(m.group(1)), int(m.group(2))
    col_a, col_b, lin_a, lin_b = caixa
    return col_a <= col <= col_b and lin_a <= lin <= lin_b


# --- lendo o que o modelo mandou ---------------------------------------

def ler_plano(entrada: dict) -> Plano:
    """
    Transforma a entrada de `propor_plano` num Plano — ou recusa.

    O modo estrito da API já garante o FORMATO. O que ele não sabe é o
    resto: se a ferramenta existe AGORA, se o arquivo está dentro da
    jaula, se a faixa faz sentido. Isso é conferido aqui, e o erro volta
    pro modelo dizendo exatamente o que corrigir.

    O motor local (Ollama) não tem modo estrito, então campo faltando
    também vira ErroDePlano, e não KeyError estourando no loop.
    """
    try:
        brutos = list(entrada["passos"])
        limites_brutos = list(entrada["limites"])
        passos = []
        for i, p in enumerate(brutos, start=1):
            passos.append(_ler_passo(i, p))
        limites = []
        for item in limites_brutos:
            categoria = str(item["categoria"])
            if categoria not in CATEGORIAS:
                raise ErroDePlano(
                    f"Categoria de limite '{categoria}' não existe. "
                    f"Use uma de {list(CATEGORIAS)}."
                )
            limites.append(Limite(str(item["o_que"]), categoria))
        return Plano(
            entendimento=str(entrada["entendimento"]),
            passos=tuple(passos),
            tamanho=str(entrada["tamanho"]),
            limites=tuple(limites),
            precisa_do_usuario=tuple(str(x) for x in entrada["precisa_do_usuario"]),
        )
    except (KeyError, TypeError) as e:
        raise ErroDePlano(f"Plano mal formado: falta ou sobra o campo {e}.")


def _ler_passo(numero: int, p: dict) -> Passo:
    ferramenta = str(p["ferramenta"])
    if ferramenta not in registry.listar():
        raise ErroDePlano(
            f"Passo {numero}: a ferramenta '{ferramenta}' não existe. "
            f"Disponíveis: {registry.listar()}."
        )
    alvo = str(p["alvo"]).strip()
    faixa = str(p["faixa"]).strip().upper()

    if registry.efeito(ferramenta) == "rascunho":
        if not alvo:
            raise ErroDePlano(
                f"Passo {numero}: '{ferramenta}' escreve num arquivo — diga qual em 'alvo'."
            )
        try:
            chave_de_arquivo(alvo)
        except CaminhoRecusado as e:
            raise ErroDePlano(f"Passo {numero}: alvo recusado. {e}")
        if faixa and _retangulo(faixa) is None:
            raise ErroDePlano(
                f"Passo {numero}: faixa '{faixa}' inválida. Use algo como "
                "'F2:F9' ou 'F2', ou deixe vazio para o arquivo inteiro."
            )

    return Passo(numero, str(p["descricao"]), ferramenta, alvo, faixa,
                 bool(p["reversivel"]))


# --- o contrato --------------------------------------------------------

def cobre(passo: Passo, ferramenta: str, alvo: Optional[Alvo]) -> bool:
    """
    Este passo aprovado cobre esta chamada?

    Mesma ferramenta, mesmo arquivo (pela chave, então o nome do rascunho
    conta como a original) e TODOS os endereços dentro da faixa. Um só de
    fora tira a chamada inteira: aprovar metade de um lote seria escrever
    sem plano a outra metade.
    """
    if passo.ferramenta != ferramenta or alvo is None:
        return False
    try:
        if chave_de_arquivo(passo.alvo) != alvo.arquivo:
            return False
    except CaminhoRecusado:
        return False
    return all(dentro_da_faixa(e, passo.faixa) for e in alvo.enderecos)


def passo_de(plano: Optional[Plano], ferramenta: str, entrada: dict) -> Optional[int]:
    """
    Que passo do plano esta chamada está fazendo? Só para a tela acender a
    estação certa: quem autoriza é classificar(), e não esta função.
    """
    if plano is None:
        return None
    mesmos = [p for p in plano.passos if p.ferramenta == ferramenta]
    try:
        alvo = registry.alvo_de(ferramenta, entrada)
    except (KeyError, TypeError, CaminhoRecusado):
        return None
    if alvo is not None:
        return next((p.numero for p in mesmos if cobre(p, ferramenta, alvo)), None)

    # Leitura não diz onde mexe. O arquivo desempata, quando há um.
    try:
        arquivo = chave_de_arquivo(entrada["caminho"])
        for p in mesmos:
            if chave_de_arquivo(p.alvo) == arquivo:
                return p.numero
    except (KeyError, TypeError, CaminhoRecusado):
        pass
    return mesmos[0].numero if mesmos else None


def classificar(plano: Optional[Plano], modo: Optional[str], aprovados: set[int],
                ferramenta: str, entrada: dict) -> tuple[str, Optional[Passo]]:
    """
    O veredito do contrato para uma chamada. Não pergunta nada a ninguém:
    só diz se ela passa ('livre') ou que tipo de pergunta ela exige.

        ('livre', passo|None)      executa sem perguntar
        ('passo', passo)           passo a passo: aprovar este passo
        ('fora_do_plano', None)    nenhum passo aprovado cobre a chamada
        ('mundo', passo|None)      efeito no mundo: pergunta sempre

    FerramentaDesconhecida não é tratada aqui: o loop já sabe o que fazer
    com ela.
    """
    nivel = registry.efeito(ferramenta)
    if nivel == "leitura":
        return "livre", None

    if nivel == "mundo":
        # O passo só serve pra pergunta dizer "passo 2: ..." — mundo
        # pergunta igual, esteja no plano ou não.
        passo = None
        if plano is not None:
            passo = next((p for p in plano.passos if p.ferramenta == ferramenta), None)
        return "mundo", passo

    # rascunho: descrever a chamada pode falhar se ela veio torta. Chamada
    # que não dá pra conferir não passa calada — vai pra pessoa decidir.
    try:
        alvo = registry.alvo_de(ferramenta, entrada)
    except (KeyError, TypeError, CaminhoRecusado):
        return "fora_do_plano", None

    if plano is None:
        return "fora_do_plano", None
    cobrem = [p for p in plano.passos if cobre(p, ferramenta, alvo)]
    if not cobrem:
        return "fora_do_plano", None

    if modo == "automatico":
        return "livre", cobrem[0]
    # Qualquer outro modo se comporta como passo a passo: na dúvida, pergunta.
    ja_aprovado = [p for p in cobrem if p.numero in aprovados]
    if ja_aprovado:
        return "livre", ja_aprovado[0]
    return "passo", cobrem[0]
