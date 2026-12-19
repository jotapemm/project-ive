"""
Portão de aprovação das ferramentas de escrita.

O `registry` já separa as ferramentas pelo efeito (leitura, rascunho,
mundo): as que não são leitura escrevem em algum lugar — o rascunho de
uma planilha, ou o mundo de verdade (tocar música, mandar e-mail). Este arquivo é o que faltava do outro lado da promessa:
quem decide se aquele efeito acontece.

O portão é uma FUNÇÃO INJETADA por quem chama o loop, e não estado
guardado aqui. O loop (`loop.Tarefa`) não sabe se do outro lado tem um
terminal, uma tela ou ninguém — então quem sabe como perguntar é quem
chamou:

    CLI        pergunta no terminal e espera o enter
    sessão     a thread da tarefa espera a pessoa clicar na tela
               (ive/sessao.py)
    HTTP       /executar não tem humano na frente; exige autorização
               ANTES, no próprio pedido, e nega o que não estiver na lista
    testes     permitem ou negam à vontade, sem nada de verdade rodando

O padrão é `negar_tudo`, e isso não é excesso de zelo: é o que garante
que ESQUECER de passar um portão nunca vire permissão. Um sistema que
falha aberto só avisa que falhou depois que o estrago aconteceu.

O que este portão NÃO é: ele não valida o conteúdo do pedido. Se a
ferramenta recebe um caminho, quem confere o caminho é `seguranca.py`; se
recebe uma URL, quem confere é a ferramenta. Aqui se decide só uma coisa
— isto pode acontecer, sim ou não.
"""

from dataclasses import dataclass, field
from typing import Callable, Iterable, Optional

from . import registry
from .plano import Passo, Plano


@dataclass(frozen=True)
class Pedido:
    """
    O que o modelo quer fazer. Congelado: o portão julga, não altera.

    `tipo` diz POR QUE a pergunta existe (ver plano.classificar):

        mundo           efeito no mundo — pergunta sempre, uma por uma
        passo           modo passo a passo: aprovar este passo do plano
        fora_do_plano   escrita que nenhum passo aprovado cobre
    """

    ferramenta: str
    entrada: dict = field(default_factory=dict)
    tipo: str = "mundo"
    passo: Optional[Passo] = None

    def resumo(self) -> str:
        """O que a pessoa lê para decidir: uma linha, ou o texto da ferramenta."""
        chamada = registry.resumo_de(self.ferramenta, self.entrada)
        if chamada is None and not self.entrada:
            chamada = self.ferramenta + "()"
        elif chamada is None:
            partes = ", ".join(f"{k}={v!r}" for k, v in self.entrada.items())
            chamada = f"{self.ferramenta}({partes})"
        if self.tipo == "fora_do_plano":
            return "fora do plano: " + chamada
        if self.tipo == "passo" and self.passo is not None:
            return f"passo {self.passo.numero} ({self.passo.descricao}): {chamada}"
        return chamada


@dataclass(frozen=True)
class Decisao:
    aprovado: bool
    motivo: str = ""


#: Assinatura de qualquer portão.
Portao = Callable[[Pedido], Decisao]


@dataclass(frozen=True)
class DecisaoPlano:
    """
    A resposta da pessoa ao plano inteiro.

    `modo` só vale quando aprovado: "automatico" (os passos de rascunho
    correm sem perguntar) ou "passo_a_passo" (cada passo pede um sim).
    """

    aprovado: bool
    modo: str = ""
    motivo: str = ""


#: Assinatura de quem decide sobre um plano. Mesma ideia do Portao: é
#: injetado por quem chama, e o padrão recusa.
PortaoDePlano = Callable[[Plano], DecisaoPlano]


def negar_tudo(pedido: Pedido) -> Decisao:
    """O padrão. Nega e explica — a mensagem volta pro modelo."""
    return Decisao(
        False,
        f"'{pedido.ferramenta}' altera o mundo e não foi autorizada nesta "
        "execução. Explique ao usuário o que você faria e peça a ele que "
        "autorize.",
    )


def permitir_tudo(pedido: Pedido) -> Decisao:
    """
    Libera geral.

    Existe para teste e para uso consciente em execução automatizada. Não
    é padrão em lugar nenhum, e não deveria virar: com ele, o cardápio de
    escrita fica do tamanho da imaginação do modelo.
    """
    return Decisao(True)


def permitir_apenas(nomes: Iterable[str]) -> Portao:
    """
    Autorização dada ANTES, por nome de ferramenta.

    É o formato que serve a um cliente sem humano na frente — HTTP, fila,
    agendador: o pedido chega dizendo o que já está autorizado, e o que
    não estiver na lista é negado. A autorização vale para ESTA execução
    e morre com ela, igual ao resto do contexto.
    """
    liberadas = set(nomes)

    def portao(pedido: Pedido) -> Decisao:
        # Passo de plano e escrita fora do plano dependem de alguém ter
        # LIDO o plano. Uma lista escrita antes do plano existir não leu.
        if pedido.tipo != "mundo":
            return Decisao(
                False,
                f"'{pedido.ferramenta}' precisa de alguém olhando o plano, e "
                "este pedido não tem quem aprove.",
            )
        if pedido.ferramenta in liberadas:
            return Decisao(True, "autorizada no pedido")
        return Decisao(
            False,
            f"'{pedido.ferramenta}' altera o mundo e não estava na lista de "
            f"ferramentas autorizadas neste pedido "
            f"({sorted(liberadas) or 'nenhuma'}).",
        )

    return portao


def perguntar_no_terminal(pedido: Pedido) -> Decisao:
    """
    Pergunta e espera. Só serve onde existe um humano no stdin.

    Duas escolhas pequenas que mudam o resultado:

    · A resposta padrão é NÃO. Quem aperta enter distraído está negando,
      não aprovando — o caminho de menor esforço tem que ser o seguro.
    · Sem stdin (rodando em serviço, cron, pipe), a pergunta não trava
      esperando alguém que não existe: nega e diz por quê.
    """
    import sys

    if not sys.stdin or not sys.stdin.isatty():
        return Decisao(False, "Sem terminal interativo para pedir aprovação.")

    print(f"\n  ⚠ A iVE quer executar: {pedido.resumo()}")
    try:
        resposta = input("    Autorizar? [s/N] ").strip().lower()
    except (EOFError, KeyboardInterrupt):
        print()
        return Decisao(False, "Aprovação interrompida pelo usuário.")

    if resposta in ("s", "sim", "y", "yes"):
        return Decisao(True, "aprovada no terminal")
    return Decisao(False, "Recusada pelo usuário.")


# --- decisão sobre o plano ------------------------------------------------

def recusar_plano(plano: Plano) -> DecisaoPlano:
    """O padrão. Sem ninguém para ler o plano, ele não vira contrato."""
    return DecisaoPlano(
        False,
        motivo="Não há ninguém nesta execução para aprovar um plano. "
               "Explique à pessoa o que você faria.",
    )


def plano_no_terminal(plano: Plano) -> DecisaoPlano:
    """
    Mostra o plano e pergunta o modo. Mesmas regras de perguntar_no_terminal:
    o padrão é NÃO, e sem terminal interativo também é não.
    """
    import sys

    if not sys.stdin or not sys.stdin.isatty():
        return DecisaoPlano(False, motivo="Sem terminal interativo para aprovar o plano.")

    print(f"\n  ▸ A iVE entendeu: {plano.entendimento}")
    for p in plano.passos:
        onde = f" em {p.alvo}" if p.alvo else ""
        faixa = f" [{p.faixa}]" if p.faixa else ""
        print(f"    {p.numero}. {p.descricao} — {p.ferramenta}{onde}{faixa}")
    print(f"    tamanho: {plano.tamanho}")
    for limite in plano.limites:
        print(f"    não consigo: {limite.o_que} ({limite.categoria})")
    for falta in plano.precisa_do_usuario:
        print(f"    preciso de você: {falta}")

    try:
        resposta = input("    Aprovar? [a]utomático / [p]asso a passo / [N]ão ").strip().lower()
    except (EOFError, KeyboardInterrupt):
        print()
        return DecisaoPlano(False, motivo="Aprovação interrompida pelo usuário.")

    if resposta in ("a", "automatico", "automático"):
        return DecisaoPlano(True, modo="automatico", motivo="aprovado no terminal")
    if resposta in ("p", "passo", "passo a passo"):
        return DecisaoPlano(True, modo="passo_a_passo", motivo="aprovado no terminal")
    return DecisaoPlano(False, motivo="Recusado pelo usuário.")
