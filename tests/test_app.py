"""
O servidor do jeito que o aplicativo de Windows usa: com crachá, porta
sorteada e morrendo junto com quem o ligou.

A pergunta que estes testes respondem: outro programa do mesmo PC consegue
conversar com a IVE que o app abriu? A resposta tem que ser não. E, sem o
app, tem que continuar tudo como era.
"""

import os
import subprocess
import sys
import threading

import httpx
import pytest
from fastapi.testclient import TestClient

from ive import config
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
    assert r.json()["detail"] == "Este servidor só atende o aplicativo da IVE."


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
    assert {"id": sid, "estado": "pronta"} in cliente.get("/sessoes").json()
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
