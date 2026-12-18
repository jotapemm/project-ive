"""
O que só o Windows sabe, e o aplicativo não tem como perguntar sozinho.

A ilha da IVE fica por cima dos outros programas, e deve duas gentilezas a
quem está trabalhando neles:

    tela cheia    numa apresentação ou num vídeo, ela sai da frente
    foco          quem clicou nela para escrever volta, depois de enviar, para
                  o programa em que estava, com o cursor no mesmo lugar

O Electron até tem um `blur()`, mas ele passa o teclado para a janela logo
atrás, que costuma ser a barra de tarefas, e não o Excel da pessoa.
"""

import ctypes
import sys
from ctypes import wintypes

# SHQueryUserNotificationState: o mesmo estado que o Windows usa para decidir
# se segura as notificações.
_OCUPADO = {
    2,  # um programa em tela cheia
    3,  # um jogo ou vídeo em tela cheia exclusiva
    4,  # modo de apresentação
}


def tela_cheia() -> bool:
    if sys.platform != "win32":
        return False
    estado = ctypes.c_int(0)
    try:
        erro = ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(estado))
    except (AttributeError, OSError):
        return False
    return erro == 0 and estado.value in _OCUPADO


# --- o foco ----------------------------------------------------------------

_antes: int = 0  # a janela em que a pessoa estava


def _user32():
    u = ctypes.WinDLL("user32", use_last_error=True)
    u.GetForegroundWindow.restype = wintypes.HWND
    u.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.c_void_p]
    for nome in ("SetForegroundWindow", "IsWindow", "IsIconic"):
        getattr(u, nome).argtypes = [wintypes.HWND]
    return u


def guardar_foco() -> bool:
    """Anota em que janela a pessoa está. Chamado antes de a ilha receber o teclado."""
    global _antes
    if sys.platform != "win32":
        return False
    _antes = _user32().GetForegroundWindow() or 0
    return bool(_antes)


def devolver_foco() -> bool:
    """
    Põe a pessoa de volta na janela anotada. Uma vez só por anotação.

    O Windows não deixa um programa qualquer trocar a janela da frente. Quem
    pode é quem está com ela, então esta thread se junta por um instante à
    fila de teclado da ilha, que é a dona da frente agora.
    """
    global _antes
    destino, _antes = _antes, 0
    if sys.platform != "win32" or not destino:
        return False
    u, k = _user32(), ctypes.WinDLL("kernel32")
    if not u.IsWindow(destino) or u.IsIconic(destino):
        return False  # fechou ou minimizou no meio do caminho
    u.PeekMessageW(ctypes.byref(wintypes.MSG()), None, 0, 0, 0)  # cria a fila desta thread
    minha = k.GetCurrentThreadId()
    dona = u.GetWindowThreadProcessId(u.GetForegroundWindow(), None)
    junta = bool(dona) and dona != minha and bool(u.AttachThreadInput(minha, dona, True))
    try:
        return bool(u.SetForegroundWindow(destino))
    finally:
        if junta:
            u.AttachThreadInput(minha, dona, False)
