"""
Escolha do motor.

    IVE_MOTOR=anthropic   (padrão)  nuvem, paga por token, bem melhor
    IVE_MOTOR=local                 seu PC via Ollama, de graça, mais burro

Trocar isso não muda nada no resto do sistema: as ferramentas, a jaula de
caminhos, o log de auditoria e a interface continuam idênticos. É essa a
prova de que o cérebro é substituível.
"""

from .. import config
from .base import Chamada, ErroDeMotor, Motor, Resposta

__all__ = ["Chamada", "ErroDeMotor", "Motor", "Resposta", "escolher", "modelos", "MOTORES"]

MOTORES = ("anthropic", "local")


def escolher(nome: str | None = None, modelo: str | None = None) -> Motor:
    """modelo: None usa o do config. Quem decide se o nome vale é o motor."""
    nome = (nome or config.MOTOR).strip().lower()

    if nome == "anthropic":
        from .nuvem import MotorNuvem
        return MotorNuvem(modelo)

    if nome == "local":
        from .local import MotorLocal
        return MotorLocal(modelo)

    raise ErroDeMotor(
        f"Motor '{nome}' não existe. Use um destes: {', '.join(MOTORES)}."
    )


def modelos(baixados: list[str] | None) -> list[dict]:
    """
    O que a tela oferece para escolher: os modelos do Ollama e o da nuvem.

    baixados: o que local.instalados() devolveu, ou None se o Ollama não
    respondeu. Vem pronto para esta função não ir à rede de novo. O motivo
    aparece dentro do menu, então é curto e sem termo técnico.
    """
    def item(motor: str, modelo: str, motivo: str = "") -> dict:
        return {"motor": motor, "modelo": modelo, "pronto": not motivo, "motivo": motivo}

    # Sempre sai pelo menos um item local, mesmo sem nenhum utilizável. Sem
    # ele, a tela só teria a nuvem para usar, e o dado do cliente sairia da
    # máquina sem ninguém ter escolhido isso.
    if not baixados:
        locais = [item("local", config.MODELO_LOCAL,
                       "Abra o Ollama neste computador e tente de novo."
                       if baixados is None else
                       "Nenhum modelo baixado no Ollama. Peça a quem instalou a iVE.")]
    else:
        # False vem antes de True: o padrão do config abre a lista.
        ordem = sorted(baixados, key=lambda m: (m != config.MODELO_LOCAL, m.lower()))
        locais = [item("local", m) for m in ordem]

    sem_chave = ("" if config.API_KEY else
                 "Falta a chave de acesso do Claude. Peça a quem instalou a iVE.")
    return locais + [item("anthropic", config.MODELO, sem_chave)]
