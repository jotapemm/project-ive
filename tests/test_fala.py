"""
A voz padrão da IVE, e como ela fala de si.

Nada aqui sintetiza áudio: carregar uma voz custa segundos e centenas de MB.
"""

import pytest

from ive import config, fala


@pytest.fixture
def vozes(tmp_path, monkeypatch):
    """Uma pasta de vozes de mentira. `pacote` diz se o kokoro-onnx existe."""
    def montar(feminina=True, masculina=True, pacote=True):
        monkeypatch.setattr(config, "VOZES", tmp_path)
        monkeypatch.setattr(config, "VOZ_PIPER", "pt_BR-faber-medium")
        monkeypatch.setattr(fala, "_tem_kokoro", lambda: pacote)
        if masculina:
            (tmp_path / "pt_BR-faber-medium.onnx").touch()
        if feminina:
            (tmp_path / "kokoro").mkdir()
            (tmp_path / "kokoro" / "kokoro-q8.onnx").touch()
            (tmp_path / "kokoro" / "pf_bella.bin").touch()
    return montar


def test_a_feminina_instalada_e_a_padrao(vozes):
    """Mesmo com IVE_VOZ_PIPER preenchido, como vinha no .env.example."""
    vozes()
    assert fala.padrao() == "pf_bella"


def test_sem_a_feminina_vale_a_do_piper(vozes):
    vozes(feminina=False)
    assert fala.padrao() == "pt_BR-faber-medium"


def test_sem_o_pacote_a_feminina_nem_aparece(vozes):
    """Oferecer uma voz que vai falhar é pior que não ter."""
    vozes(pacote=False)
    assert [v["nome"] for v in fala.disponiveis()] == ["pt_BR-faber-medium"]
    assert fala.padrao() == "pt_BR-faber-medium"


def test_quem_nao_escolhe_voz_fala_com_a_padrao(vozes, monkeypatch):
    vozes()
    usada = []
    monkeypatch.setattr(fala, "_falar_kokoro", lambda t, nome, r: usada.append(nome) or b"")
    fala.sintetizar("oi")
    assert usada == ["pf_bella"]


def test_saude_diz_a_mesma_padrao(vozes):
    from fastapi.testclient import TestClient
    from ive.servidor import app
    vozes()
    assert TestClient(app).get("/saude").json()["fala_padrao"] == "pf_bella"


def test_ela_fala_de_si_no_feminino():
    assert config.PROMPT_SISTEMA.startswith("Você é a iVE")
    assert "no feminino" in config.PROMPT_SISTEMA
    assert "o IVE" not in config.PROMPT_SISTEMA
