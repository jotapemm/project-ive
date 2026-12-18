"""
O que a iVE alcança neste computador: cada coisa com um estado e uma frase que
diz o que fazer.

Conferir é só olhar se está lá. Nada aqui abre programa, nem lê o conteúdo de
planilha, e-mail ou boleto.

Cada conferência roda na sua thread, com prazo: uma pasta de rede desligada
segura quem pergunta por ela por meio minuto, e a tela não pode esperar junto.
"""

import importlib.util
import os
import sys
import threading
import time
from pathlib import Path
from typing import Callable

from . import config, envios, fala, voicestudio

PRAZO = 4.0
LIGADA, DESLIGADA, PROBLEMA = "ligada", "desligada", "problema"
Resposta = tuple[str, str]  # (estado, frase)


def _modelo() -> Resposta:
    from .motores import ErroDeMotor, local
    try:
        baixados = local.instalados(prazo=2.0)
    except ErroDeMotor:
        return DESLIGADA, "Abra o Ollama para eu pensar neste computador."
    querido = config.MODELO_LOCAL
    if querido in baixados or any(m.split(":")[0] == querido.split(":")[0] for m in baixados):
        return LIGADA, "Pronto."
    return PROBLEMA, f"O Ollama está aberto, mas falta o modelo. Rode: ollama pull {querido}"


def _registrado(classe: str) -> bool:
    """O programa se apresentou ao Windows? É assim que se sabe sem abri-lo."""
    if sys.platform != "win32":
        return False
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, rf"{classe}\CLSID"):
            return True
    except OSError:
        return False


def _outlook_novo() -> bool:
    return Path(os.getenv("LOCALAPPDATA", ""), "Microsoft", "WindowsApps", "olk.exe").exists()


def _excel() -> Resposta:
    if _registrado("Excel.Application"):
        return LIGADA, "Instalado. Eu abro quando precisar."
    return DESLIGADA, "Não achei o Excel. Sem ele eu leio planilhas, mas não escrevo nelas."


def _outlook() -> Resposta:
    if _registrado("Outlook.Application"):
        return LIGADA, "Instalado. Ainda não mexo nele: os rascunhos de e-mail não existem."
    if _outlook_novo():
        return PROBLEMA, "Só achei o Outlook novo. Eu preciso do Outlook clássico."
    return DESLIGADA, "Não achei o Outlook clássico."


def _pastas() -> Resposta:
    try:
        rotinas = envios.rotinas()
    except (ValueError, OSError, AttributeError):
        rotinas = {}
    if not rotinas:
        return DESLIGADA, "Nenhuma rotina configurada ainda."
    faltas = []
    for nome, r in rotinas.items():
        titulo = r.get("titulo") or nome
        if not os.path.isfile(r.get("planilha", "")):
            faltas.append(f"{titulo}: não acho a planilha")
        if not os.path.isdir(r.get("pasta_boletos", "")):
            faltas.append(f"{titulo}: não alcanço a pasta dos boletos")
    if faltas:
        return PROBLEMA, "; ".join(faltas) + ". Confira se o servidor está ligado."
    return LIGADA, "Planilhas e pastas no lugar."


def _voz() -> Resposta:
    vozes = [v for v in fala.disponiveis() if v["motor"] != "voicestudio"]
    ouve = importlib.util.find_spec("faster_whisper") is not None
    if vozes and ouve:
        return LIGADA, "Eu ouço e falo."
    if vozes:
        return PROBLEMA, "Eu falo, mas não ouço: falta o faster-whisper."
    if ouve:
        return PROBLEMA, "Eu ouço, mas não falo: nenhuma voz instalada."
    return DESLIGADA, "Sem voz instalada. Escrever funciona."


def _voicestudio() -> Resposta:
    try:
        n = len(voicestudio.perguntar())
    except voicestudio.Fechado as e:
        return DESLIGADA, f"{e} É opcional: eu tenho a minha voz."
    return LIGADA, f"Aberto, com {n} {'voz' if n == 1 else 'vozes'}. Escolha em Ajustes."


# id, nome na tela, quem confere, e se a falta dela merece um sinal na barra
LISTA: list[tuple[str, str, Callable[[], Resposta], bool]] = [
    ("modelo", "Modelo local", _modelo, True),
    ("pastas", "Pastas das rotinas", _pastas, True),
    ("excel", "Excel", _excel, True),
    ("outlook", "Outlook", _outlook, False),
    ("voz", "Voz", _voz, False),
    ("voicestudio", "VoiceStudio", _voicestudio, False),
]

# As que ainda não voltaram. Conferir de novo não abre outra thread por cima.
_presas: dict[str, threading.Thread] = {}
_tranca = threading.Lock()


def verificar(prazo: float = PRAZO) -> list[dict]:
    respostas: dict[str, Resposta] = {}

    def conferir(ident: str, f: Callable[[], Resposta]) -> None:
        try:
            respostas[ident] = f()
        except Exception as e:  # noqa: BLE001  uma conferência quebrada não leva as outras
            respostas[ident] = (PROBLEMA, f"Não consegui conferir ({type(e).__name__}).")

    with _tranca:
        for ident, _, f, _ in LISTA:
            if ident in _presas and _presas[ident].is_alive():
                continue
            _presas[ident] = threading.Thread(target=conferir, args=(ident, f), daemon=True)
            _presas[ident].start()
        threads = dict(_presas)
    fim = time.monotonic() + prazo
    for t in threads.values():
        t.join(max(0.0, fim - time.monotonic()))

    demorou = (PROBLEMA, "Não respondeu a tempo. Confira se o servidor está ligado.")
    return [{"id": ident, "nome": nome, "importa": importa,
             **dict(zip(("estado", "frase"), respostas.get(ident, demorou)))}
            for ident, nome, _, importa in LISTA]
