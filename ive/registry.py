"""
Registro de ferramentas da IVE.

Regra de ouro: se a ferramenta não está registrada aqui, o agente NÃO consegue
executá-la. Não importa o que o modelo alucine, o que o usuário peça ou o que
venha escrito dentro de um PDF. O cardápio é o limite físico do agente.
"""

import json
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional

# nome -> {"func", "description", "input_schema", "efeito", "alvo", "tabela"}
_REGISTRO: Dict[str, Dict[str, Any]] = {}

# Quanto uma ferramenta mexe no mundo — e, por isso, quem precisa aprovar.
#
#   leitura   só olha. Não passa por portão nenhum.
#   rascunho  escreve numa CÓPIA que a IVE nunca salva (ex.: o Excel ao
#             vivo). Cabe na aprovação de um plano.
#   mundo     tem efeito de verdade: tocar música, mandar e-mail, salvar
#             por cima da original. Pede confirmação uma por uma, sempre.
EFEITOS = ("leitura", "rascunho", "mundo")


class FerramentaDesconhecida(Exception):
    pass


@dataclass(frozen=True)
class Alvo:
    """
    Onde uma chamada de escrita vai mexer, num formato comparável.

    É o que o contrato do plano confere: o passo aprovado diz "arquivo X,
    faixa F2:F9", e a chamada tem que caber ali. `arquivo` já vem
    normalizado (ver seguranca.chave_de_arquivo), então dois jeitos de
    escrever o mesmo arquivo dão a mesma chave.
    """

    arquivo: str
    enderecos: tuple[str, ...] = ()


# Letras de uma tabela que vão para o modelo. O local tem 8192 tokens para a
# conversa inteira, e só o prompt e o cardápio já levam mais de 3 mil: com 60
# clientes a tabela não cabia, e o pedido morria.
TETO_DA_TABELA = 4000


def ferramenta(nome: str, descricao: str, schema: dict,
               efeito: str = "leitura",
               alvo: Optional[Callable[[dict], Alvo]] = None,
               tabela: bool = False,
               teto: int = 0,
               resumo: Optional[Callable[[dict], str]] = None):
    """
    Decorator que registra uma função como ferramenta disponível ao modelo.

    efeito: um de EFEITOS. Quando o MODELO pede uma ferramenta que não é
    de leitura, ela passa pelo contrato do plano e, se preciso, pelo portão
    de aprovação — ver ive/plano.py e ive/aprovacao.py. Quando um humano
    chama a mesma ferramenta direto (POST /ferramentas/{nome}), não passa:
    ali a escolha já foi dele.

    alvo: função que lê a entrada da chamada e diz onde ela vai mexer.
    Obrigatória em 'rascunho' — sem ela, não há como conferir se a escrita
    cabe no plano aprovado, e uma escrita que não dá pra conferir não entra.

    tabela: o resultado são linhas para a pessoa conferir. Ele vai inteiro
    para a tela e para o registro, sem passar pelo texto do modelo. O modelo
    recebe o que couber em `teto` letras: ver para_o_modelo().

    resumo: transforma a entrada no texto do cartão de aprovação. Sem ela, o
    cartão mostra `nome(arg=valor, ...)`, que serve para uma música e não serve
    para quarenta destinatários.
    """
    # As duas recusas acontecem ANTES de registrar: ferramenta mal
    # declarada não pode ficar meio-registrada no cardápio.
    if efeito not in EFEITOS:
        raise ValueError(f"Efeito '{efeito}' não existe. Use um de {EFEITOS}.")
    if efeito == "rascunho" and alvo is None:
        raise ValueError(f"Ferramenta de rascunho '{nome}' precisa de alvo=.")

    def decorator(func: Callable[..., Any]) -> Callable[..., Any]:
        if nome in _REGISTRO:
            raise ValueError(f"Ferramenta '{nome}' já registrada")
        _REGISTRO[nome] = {
            "func": func,
            "description": descricao,
            "input_schema": schema,
            "efeito": efeito,
            "alvo": alvo,
            "tabela": tabela,
            "teto": teto or TETO_DA_TABELA,
            "resumo": resumo,
        }
        return func

    return decorator


def especificacao_para_api() -> List[dict]:
    """
    Formato que a API da Anthropic espera no parâmetro `tools`.

    A descrição de quem escreve ganha uma etiqueta — "[rascunho]" ou
    "[mundo]" — porque o prompt de sistema ensina o modelo a planejar
    antes de usar essas. Sem a etiqueta ele teria que adivinhar quais são.
    """
    return [
        {
            "name": nome,
            "description": (
                meta["description"] if meta["efeito"] == "leitura"
                else f"[{meta['efeito']}] {meta['description']}"
            ),
            "input_schema": meta["input_schema"],
        }
        for nome, meta in _REGISTRO.items()
    ]


def _meta(nome: str) -> Dict[str, Any]:
    if nome not in _REGISTRO:
        raise FerramentaDesconhecida(nome)
    return _REGISTRO[nome]


def efeito(nome: str) -> str:
    return _meta(nome)["efeito"]


def eh_escrita(nome: str) -> bool:
    """Atalho: qualquer coisa que não seja leitura escreve em algum lugar."""
    return efeito(nome) != "leitura"


def alvo_de(nome: str, entrada: dict) -> Optional[Alvo]:
    """Onde esta chamada vai mexer, ou None se a ferramenta não declara."""
    extrair = _meta(nome)["alvo"]
    return extrair(entrada) if extrair else None


def resumo_de(nome: str, entrada: dict) -> Optional[str]:
    """
    O texto do cartão de aprovação, ou None para usar o padrão.

    A entrada chega aqui ANTES de qualquer validação: veio do modelo, e pode
    estar torta. Um resumo que quebra não pode derrubar a pergunta.
    """
    montar = _REGISTRO.get(nome, {}).get("resumo")
    try:
        return montar(entrada) if montar else None
    except Exception:
        return None


def eh_tabela(nome: str) -> bool:
    return _REGISTRO.get(nome, {}).get("tabela", False)


def para_o_modelo(nome: str, saida: Any) -> Any:
    """
    O resultado como o modelo vai lê-lo: tabela grande vai só com as primeiras
    linhas. Os totais ficam, porque são campos à parte, e as listas curtas entram
    primeiro: lista cortada a zero vira "não há nenhum" na boca dele.
    """
    def letras(x: Any) -> int:
        return len(json.dumps(x, ensure_ascii=False, default=str))

    if not eh_tabela(nome) or not isinstance(saida, dict):
        return saida
    teto = _REGISTRO[nome]["teto"]
    if letras(saida) <= teto:
        return saida
    listas = {k: v for k, v in saida.items() if isinstance(v, list)}
    sobra = teto - letras({k: v for k, v in saida.items() if k not in listas})
    curta, cortes = dict(saida), []
    for chave, itens in sorted(listas.items(), key=lambda par: letras(par[1])):
        cabem = []
        for item in itens:
            sobra -= letras(item)
            if sobra < 0:
                break
            cabem.append(item)
        if len(cabem) < len(itens):
            curta[chave] = cabem
            cortes.append(f"{chave}: {len(cabem)} de {len(itens)}")
    curta["aviso"] = ("A pessoa já vê a tabela inteira na tela. Responda em até três frases "
                      "curtas: os totais e o que falta. Não liste as linhas. Para você só vieram "
                      f"as primeiras ({'; '.join(cortes)}): do que não veio não afirme nada, e "
                      "não comente este corte, que ela não vê.")
    return curta


def listar() -> List[str]:
    return sorted(_REGISTRO.keys())


def executar(nome: str, entrada: dict) -> Any:
    """
    Executa a ferramenta. Quem chama isso é o Python, nunca o modelo.
    O modelo apenas *pede*.
    """
    if nome not in _REGISTRO:
        raise FerramentaDesconhecida(
            f"Ferramenta '{nome}' não existe. Disponíveis: {listar()}"
        )
    return _REGISTRO[nome]["func"](**entrada)
