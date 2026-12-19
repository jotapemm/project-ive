"""
O servidor do jeito que o aplicativo de Windows usa: com crachá, porta
sorteada e morrendo junto com quem o ligou.

A pergunta que estes testes respondem: outro programa do mesmo PC consegue
conversar com a IVE que o app abriu? A resposta tem que ser não. E, sem o
app, tem que continuar tudo como era.
"""

import os
import queue
import subprocess
import sys
import threading

import httpx
import pytest
from fastapi.testclient import TestClient

from ive import config, janela, sessao
from ive.servidor import app

CABECALHO = "X-IVE-Cracha"


@pytest.fixture
def cliente():
    with TestClient(app) as c:
        yield c


# --- o crachá ----------------------------------------------------------

def test_sem_cracha_configurado_atende_todo_mundo(cliente, monkeypatch):
    monkeypatch.setattr(config, "CRACHA", "")
    assert cliente.get("/historico").status_code == 200


def test_sem_cabecalho_recusa(cliente, monkeypatch):
    monkeypatch.setattr(config, "CRACHA", "segredo-do-app")
    r = cliente.get("/historico")
    assert r.status_code == 401
    assert r.json()["detail"] == "Este servidor só atende o aplicativo da iVE."


@pytest.mark.parametrize("errado", [b"outro", b"segredo-do-ap", b"", "crachá".encode()])
def test_cracha_errado_recusa(cliente, monkeypatch, errado):
    monkeypatch.setattr(config, "CRACHA", "segredo-do-app")
    assert cliente.get("/historico", headers={CABECALHO: errado}).status_code == 401


def test_cracha_vale_para_escrita_tambem(cliente, monkeypatch):
    monkeypatch.setattr(config, "CRACHA", "segredo-do-app")
    assert cliente.post("/ferramentas/listar_arquivos", json={}).status_code == 401


def test_cracha_certo_atende(cliente, monkeypatch):
    monkeypatch.setattr(config, "CRACHA", "segredo-do-app")
    r = cliente.get("/historico", headers={CABECALHO: "segredo-do-app"})
    assert r.status_code == 200


# --- quais conversas estão abertas -------------------------------------

def test_lista_as_sessoes_abertas(cliente, roteiro):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    assert {"id": sid, "estado": "pronta", "eventos": 0} in cliente.get("/sessoes").json()
    cliente.delete(f"/sessoes/{sid}")
    assert sid not in [s["id"] for s in cliente.get("/sessoes").json()]


# --- o processo inteiro, de verdade ------------------------------------

def test_processo_avisa_a_porta_e_morre_com_o_pai(tmp_path):
    """
    Fechar o stdin é o que acontece quando o app some, até pelo Gerenciador
    de Tarefas. O Python não pode ficar para trás segurando o Excel.
    """
    ambiente = {**os.environ, "IVE_CRACHA": "segredo-do-app", "IVE_MOTOR": "local",
                "IVE_LOGS": str(tmp_path), "PYTHONUTF8": "1"}
    p = subprocess.Popen([sys.executable, "-m", "ive.app"], cwd=config.RAIZ, env=ambiente,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
    salva_vidas = threading.Timer(90, p.kill)  # readline não tem prazo próprio
    salva_vidas.start()
    try:
        porta = None
        for linha in p.stdout:
            if linha.startswith("IVE_PORTA="):
                porta = int(linha.split("=")[1])
                break
        assert porta, "o servidor não disse em que porta está"

        url = f"http://127.0.0.1:{porta}/historico"
        assert httpx.get(url, timeout=30).status_code == 401
        assert httpx.get(url, timeout=30,
                         headers={CABECALHO: "segredo-do-app"}).status_code == 200

        p.stdin.close()
        p.wait(timeout=10)
    finally:
        salva_vidas.cancel()
        p.kill()
        p.stdout.close()


# --- a ilha ----------------------------------------------------------------

def test_fluxo_que_segue_so_termina_com_a_conversa(cliente, roteiro):
    from conftest import texto
    roteiro(texto("olá"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    s = sessao.obter(sid)
    s.mandar("oi")
    s._thread.join(5)
    # Encerra por fora enquanto o fluxo está aberto: é isso que o fecha.
    threading.Timer(0.3, s.encerrar).start()
    with cliente.stream("GET", f"/sessoes/{sid}/eventos?desde=0&seguir=1") as r:
        linhas = [x for x in r.iter_lines() if x.startswith("data:")]
    assert '"pronta"' in linhas[-2] and '"encerrada"' in linhas[-1]


def test_sessoes_dizem_quantos_eventos_ja_houve(cliente, roteiro):
    """Quem chega depois precisa saber o que é passado, para não comemorar de novo."""
    from conftest import texto
    roteiro(texto("olá"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    s = sessao.obter(sid)
    s.mandar("oi")
    s._thread.join(5)
    aberta = next(x for x in cliente.get("/sessoes").json() if x["id"] == sid)
    assert aberta["eventos"] == 4  # pedido, rodando, resposta, pronta


@pytest.mark.parametrize("estado,cheia", [(2, True), (3, True), (4, True), (5, False), (1, False)])
def test_tela_cheia_segue_o_que_o_windows_diz(cliente, monkeypatch, estado, cheia):
    class Shell:
        @staticmethod
        def SHQueryUserNotificationState(p):
            p._obj.value = estado
            return 0
    monkeypatch.setattr(janela.ctypes, "windll", type("W", (), {"shell32": Shell})(), raising=False)
    monkeypatch.setattr(janela.sys, "platform", "win32")
    assert cliente.get("/tela-cheia").json() == {"cheia": cheia}


def test_devolver_o_foco_sem_ter_guardado_nao_faz_nada(cliente, monkeypatch):
    monkeypatch.setattr(janela, "_antes", 0)
    assert cliente.post("/foco/devolver").json() == {"feito": False}
    assert cliente.post("/foco/qualquer").status_code == 422


def test_o_foco_guardado_vale_uma_vez_so(monkeypatch):
    """Devolver de novo, minutos depois, arrancaria a pessoa de onde ela está."""
    idas = []

    class U:
        GetForegroundWindow = staticmethod(lambda: 77)
        IsWindow = staticmethod(lambda h: True)
        IsIconic = staticmethod(lambda h: False)
        PeekMessageW = staticmethod(lambda *a: 0)
        GetWindowThreadProcessId = staticmethod(lambda h, p: 0)
        SetForegroundWindow = staticmethod(lambda h: idas.append(h) or True)
    monkeypatch.setattr(janela, "_user32", lambda: U)
    monkeypatch.setattr(janela.sys, "platform", "win32")
    assert janela.guardar_foco()
    assert janela.devolver_foco() and not janela.devolver_foco()
    assert idas == [77]


# O que o app faz: um cano aberto no stdin, e uma biblioteca grande carregada
# só quando a pessoa pede. O scipy é a que o porteiro puxa.
_CARREGA_DEPOIS = """
import sys, threading, types
from ive import app
servidor = types.SimpleNamespace(should_exit=False)
threading.Thread(target=app._sair_com_o_pai, args=(servidor, app._cano_do_pai()), daemon=True).start()
import time; time.sleep(0.5)
import scipy.linalg
print("carregou", flush=True)
while not servidor.should_exit: time.sleep(0.05)
print("viu o pai sair", flush=True)
"""


def test_biblioteca_carregada_no_meio_do_uso_nao_trava():
    """
    No Windows, carregar certas DLLs pergunta o tipo do stdin, e essa pergunta
    espera quem estiver lendo dele. Com a vigia lendo o stdin, o primeiro pedido
    do app ficava preso para sempre, e só no app: nos testes não há cano.
    """
    p = subprocess.Popen([sys.executable, "-c", _CARREGA_DEPOIS], cwd=config.RAIZ,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    linhas = queue.Queue()
    threading.Thread(target=lambda: [linhas.put(l.strip()) for l in p.stdout], daemon=True).start()
    try:
        assert linhas.get(timeout=60) == "carregou"
        p.stdin.close()  # e continua percebendo que o app fechou
        assert linhas.get(timeout=10) == "viu o pai sair"
    finally:
        # O python do .venv é um lançador: matar só ele deixaria o filho vivo.
        if p.poll() is None:
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
