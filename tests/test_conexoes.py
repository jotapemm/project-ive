"""
As conexões, e a voz emprestada do VoiceStudio.

O VoiceStudio aqui é um servidor de mentira que segue a documentação dele: não
se abre o de verdade, nem se toca na rede.
"""

import json
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from ive import conexoes, config, fala, voicestudio
from ive.servidor import app


@pytest.fixture(autouse=True)
def do_zero(monkeypatch, tmp_path):
    monkeypatch.setattr(voicestudio, "_visto", (-1e9, []))
    monkeypatch.setattr(conexoes, "_presas", {})
    monkeypatch.setattr(config, "ENVIOS", tmp_path / "envios.json")


@pytest.fixture
def estudio(monkeypatch):
    """estudio(resposta_das_vozes) finge o VoiceStudio. Devolve os pedidos."""
    def montar(vozes={"voices": [{"voice_id": "v1", "id": "v1", "name": "Bia"}]}, som=b"RIFFxxxx"):  # noqa: B006
        pedidos = []

        def atender(_t, pedido):
            pedidos.append(pedido)
            if vozes is None:
                raise httpx.ConnectError("recusou")
            if pedido.url.path == "/v1/audio/voices":
                return httpx.Response(200, json=vozes) if not isinstance(vozes, str) else httpx.Response(200, text=vozes)
            return httpx.Response(200, content=som)
        monkeypatch.setattr(httpx.HTTPTransport, "handle_request", atender)
        return pedidos
    return montar


# --- VoiceStudio -----------------------------------------------------------

def test_aberto_as_vozes_dele_aparecem_com_nome(estudio):
    estudio()
    v = next(v for v in fala.disponiveis() if v["motor"] == "voicestudio")
    assert v["nome"] == "vs:v1" and v["rotulo"] == "VoiceStudio: Bia"


def test_a_voz_dele_nunca_e_a_padrao(estudio, monkeypatch, tmp_path):
    """A que vem nele é de uso não comercial: só entra se alguém escolher."""
    estudio()
    monkeypatch.setattr(config, "VOZES", tmp_path)
    assert not fala.padrao().startswith("vs:")


def test_fala_com_a_voz_escolhida_e_o_ritmo_vira_velocidade(estudio):
    pedidos = estudio()
    assert fala.sintetizar("oi", "vs:v1", 2.0) == b"RIFFxxxx"
    corpo = json.loads(pedidos[-1].content)
    assert (corpo["voice"], corpo["input"], corpo["speed"]) == ("v1", "oi", 0.5)


@pytest.mark.parametrize("vozes,som", [(None, b""), ({"voices": [{"id": "v1", "name": "x"}]}, b"<html>")])
def test_fechou_ou_respondeu_errado_ela_usa_a_propria_voz(estudio, monkeypatch, vozes, som):
    estudio(vozes, som)
    monkeypatch.setattr(fala, "padrao", lambda: "propria")
    monkeypatch.setattr(fala, "_motor_de", lambda n: "piper")
    monkeypatch.setattr(fala, "_falar_piper", lambda t, n, r: f"{n}:{t}".encode())
    assert fala.sintetizar("oi", "vs:v1") == b"propria:oi"


@pytest.mark.parametrize("torto", ["<html>outro programa</html>", {"x": 1}, [], [{"nada": 1}]])
def test_outro_programa_na_porta_nao_vira_voz(estudio, torto):
    estudio(torto)
    assert voicestudio.vozes() == []


def test_so_vale_neste_computador(estudio, monkeypatch):
    pedidos = estudio()
    monkeypatch.setattr(config, "VOICESTUDIO_URL", "http://10.0.0.5:3900")
    assert voicestudio.vozes() == []
    with pytest.raises(voicestudio.Fechado):
        voicestudio.falar("nome de cliente", "vs:v1")
    assert pedidos == []


def test_nao_pergunta_a_cada_frase(estudio):
    pedidos = estudio(None)
    for _ in range(5):
        voicestudio.vozes()
    assert len(pedidos) == 1


def test_conferir_as_conexoes_ja_traz_as_vozes_de_quem_acabou_de_abrir(estudio):
    """A lista diz "Escolha em Ajustes": as vozes têm de estar lá."""
    estudio(None)
    assert voicestudio.vozes() == []
    estudio({"voices": [{"voice_id": "default", "name": "default"}]})
    assert conexoes._voicestudio()[0] == "ligada"
    assert [v["rotulo"] for v in voicestudio.vozes()] == ["VoiceStudio: voz padrão"]


# --- a lista ----------------------------------------------------------------

def _por_id(lista):
    return {c["id"]: c for c in lista}


def test_a_lista_vem_inteira_e_com_frase(estudio):
    estudio(None)
    with TestClient(app) as c:
        lista = c.get("/conexoes").json()
    assert [x["id"] for x in lista] == ["modelo", "pastas", "excel", "outlook", "voz", "voicestudio"]
    assert all(x["frase"] and x["estado"] in ("ligada", "desligada", "problema") for x in lista)
    assert _por_id(lista)["modelo"]["estado"] == "desligada"


def test_pasta_que_nao_responde_nao_segura_a_tela_nem_acumula(monkeypatch):
    solta = threading.Event()
    monkeypatch.setattr(conexoes, "LISTA", [
        ("rede", "Rede", lambda: solta.wait(20) and ("ligada", "x"), True),
        ("rapida", "Rápida", lambda: ("ligada", "ok"), True)])
    antes, inicio = threading.active_count(), time.monotonic()
    for _ in range(4):
        r = _por_id(conexoes.verificar(prazo=0.2))
    assert time.monotonic() - inicio < 3
    assert r["rapida"]["estado"] == "ligada" and r["rede"]["estado"] == "problema"
    assert threading.active_count() <= antes + 1
    solta.set()


def test_rotina_com_caminho_errado_diz_qual_e_o_que(tmp_path):
    plan = tmp_path / "c.xlsx"
    plan.touch()
    config.ENVIOS.write_text(json.dumps({"rotinas": {"hc": {
        "titulo": "Compensação", "planilha": str(plan), "pasta_boletos": str(tmp_path / "nao")}}}), encoding="utf-8")
    estado, frase = conexoes._pastas()
    assert estado == "problema" and "Compensação" in frase and "pasta" in frase and "planilha" not in frase


@pytest.mark.parametrize("classico,novo,estado,diz", [
    (True, True, "ligada", "Instalado"), (False, True, "problema", "clássico"), (False, False, "desligada", "Não achei")])
def test_outlook_novo_sozinho_nao_serve(monkeypatch, classico, novo, estado, diz):
    monkeypatch.setattr(conexoes, "_registrado", lambda c: classico)
    monkeypatch.setattr(conexoes, "_outlook_novo", lambda: novo)
    e, frase = conexoes._outlook()
    assert e == estado and diz in frase
