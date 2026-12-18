"""
A voz do VoiceStudio (github.com/debpalash/voicestudio), se ele estiver aberto.

É um programa à parte, que a pessoa instala e abre. A iVE só conversa com a
API local dele, e não leva nada dele junto: o código é AGPL-3.0.

ATENÇÃO À LICENÇA DA VOZ. A que vem por padrão (OmniVoice) é CC-BY-NC, só para
uso não comercial. Por isso nenhuma voz daqui é escolhida sozinha, e a tela
avisa antes.
"""

import threading
import time
from typing import Optional
from urllib.parse import urlsplit

import httpx

from . import config

PREFIXO = "vs:"
_VALE = 20.0        # segundos até perguntar de novo se ele está aberto
_LOCAIS = {"127.0.0.1", "localhost", "::1"}

_visto: tuple[float, list[dict]] = (-1e9, [])
_tranca = threading.Lock()


class Fechado(Exception):
    """Ele não está aberto, ou quem responde naquela porta não é ele."""


def _url() -> str:
    """Só endereço deste computador: o que ela fala tem nome e valor de cliente."""
    url = config.VOICESTUDIO_URL.rstrip("/")
    if urlsplit(url).hostname not in _LOCAIS:
        raise Fechado("O endereço do VoiceStudio não é deste computador.")
    return url


def perguntar(prazo: float = 2.0) -> list[dict]:
    """
    As vozes dele, agora. Fechado se não responder direito. O que ouvir aqui
    fica guardado para vozes().

    Aberto, ele atende na hora. O prazo curto de conexão é pelo caso comum, o
    de ele estar fechado: a tela pergunta por isto ao abrir.
    """
    global _visto
    _visto = (time.monotonic(), [])
    try:
        r = httpx.get(f"{_url()}/v1/audio/voices", timeout=httpx.Timeout(prazo, connect=0.3))
        r.raise_for_status()
        corpo = r.json()
        lista = corpo if isinstance(corpo, list) else corpo.get("voices") or corpo.get("data") or []
        vozes = [{"id": str(v.get("voice_id") or v["id"]), "nome": str(v.get("name") or v.get("id"))}
                 for v in lista]
    except Fechado:
        raise
    except Exception as e:  # recusou, demorou, ou é outro programa na porta
        raise Fechado("O VoiceStudio não está aberto.") from e
    if not vozes:
        raise Fechado("O VoiceStudio está aberto, mas não tem voz nenhuma.")
    _visto = (time.monotonic(), [
        {"nome": PREFIXO + v["id"], "motor": "voicestudio", "genero": "?", "rapida": False,
         "rotulo": "VoiceStudio: " + ("voz padrão" if v["id"] == "default" else v["nome"])}
        for v in vozes])
    return vozes


def vozes() -> list[dict]:
    """
    As vozes dele no formato de fala.disponiveis(). Vazio se estiver fechado.

    Guarda a resposta por uns segundos: a lista é pedida a cada frase falada, e
    uma porta fechada demora a recusar no Windows.
    """
    with _tranca:
        if time.monotonic() - _visto[0] >= _VALE:
            try:
                perguntar()
            except Fechado:
                pass
        return _visto[1]


def falar(texto: str, nome: str, ritmo: Optional[float] = None) -> bytes:
    """Texto -> WAV. `ritmo` como no resto da casa: maior = mais devagar."""
    global _visto
    try:
        r = httpx.post(f"{_url()}/v1/audio/speech", timeout=httpx.Timeout(120.0, connect=2.0), json={
            "model": "tts-1",  # o motor que estiver ativo nele
            "voice": nome.removeprefix(PREFIXO),
            "input": texto,
            "response_format": "wav",
            "speed": min(4.0, max(0.25, 1 / (ritmo or 1.0))),
        })
        r.raise_for_status()
    except Fechado:
        raise
    except Exception as e:
        _visto = (-1e9, [])  # fechou no meio: pergunta de novo na próxima
        raise Fechado("O VoiceStudio parou de responder.") from e
    if r.content[:4] != b"RIFF":
        raise Fechado("O VoiceStudio respondeu algo que não é som.")
    return r.content
