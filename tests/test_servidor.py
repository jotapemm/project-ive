"""
Testes do servidor HTTP. Rodam SEM chamar a API da Anthropic — só tocam
as rotas diretas, que não passam pelo modelo.

A pergunta que estes testes respondem: pôr HTTP na frente abriu algum
buraco que a CLI não tinha? A resposta tem que ser não.

    python -m pytest -q
"""

import pytest
from fastapi.testclient import TestClient

from ive.servidor import app

PLANILHA = "clientes_agosto.xlsx"


@pytest.fixture(scope="module")
def cliente():
    with TestClient(app) as c:
        yield c


# --- estado ------------------------------------------------------------

def test_saude_lista_o_cardapio(cliente):
    r = cliente.get("/saude")
    assert r.status_code == 200
    assert "ler_planilha" in r.json()["ferramentas"]


def test_saude_nao_vaza_a_chave(cliente):
    """tem_chave é booleano. A chave em si nunca sai por rota nenhuma."""
    corpo = r"{}".format(cliente.get("/saude").text)
    assert "sk-ant" not in corpo
    assert isinstance(cliente.get("/saude").json()["tem_chave"], bool)


# --- chamada direta de automação (sem IA no meio) ----------------------

def test_ferramenta_direta_funciona(cliente):
    r = cliente.post(f"/ferramentas/ler_planilha", json={"caminho": PLANILHA})
    assert r.status_code == 200
    assert r.json()["total_linhas"] == 8


def test_ferramenta_direta_acha_os_problemas_plantados(cliente):
    r = cliente.post("/ferramentas/inspecionar_coluna",
                     json={"caminho": PLANILHA, "coluna": "E-mail"})
    assert r.json()["vazios"] == 1
    assert r.json()["duplicados"] == 2


# --- o cardápio continua sendo o limite físico, também por HTTP --------

def test_ferramenta_fora_do_cardapio_da_404(cliente):
    r = cliente.post("/ferramentas/enviar_email",
                     json={"para": "alguem@exemplo.com"})
    assert r.status_code == 404


@pytest.mark.parametrize("malicioso", [
    "../../../etc/passwd",
    "../.env",
    "C:/Windows/System32/config/SAM",
])
def test_jaula_de_caminhos_vale_por_http(cliente, malicioso):
    r = cliente.post("/ferramentas/ler_planilha", json={"caminho": malicioso})
    assert r.status_code == 403


def test_argumento_invalido_da_400_e_nao_500(cliente):
    r = cliente.post("/ferramentas/ler_planilha", json={"coluna": "E-mail"})
    assert r.status_code == 400


# --- auditoria ---------------------------------------------------------

def test_historico_responde(cliente):
    assert cliente.get("/historico").status_code == 200


def test_execucao_inexistente_da_404(cliente):
    assert cliente.get("/execucoes/999999").status_code == 404


def test_pedido_vazio_nao_gasta_api(cliente):
    """Barrado antes de chegar no modelo — logo, antes de custar."""
    assert cliente.post("/executar", json={"texto": "   "}).status_code == 400


# --- voz ---------------------------------------------------------------
# Não carregam o Whisper: testam os PORTÕES, que é onde mora o risco de
# alguém derrubar o servidor mandando lixo. Carregar o modelo custa ~600MB
# de RAM e vários segundos — não é coisa pra suíte de teste.

def test_audio_vazio_da_400_e_nao_500(cliente):
    r = cliente.post("/voz/ouvir", files={"audio": ("v.webm", b"", "audio/webm")})
    assert r.status_code == 400


def test_audio_gigante_e_recusado_antes_de_transcrever(cliente):
    """
    Push-to-talk gera clipe curto. Um arquivo enorme aqui é engano ou
    abuso — e transcrever antes de conferir o tamanho seria um jeito
    barato de travar a máquina.
    """
    from ive import config

    demais = b"\0" * ((config.MAX_AUDIO_MB + 1) * 1024 * 1024)
    r = cliente.post(
        "/voz/ouvir", files={"audio": ("grande.webm", demais, "audio/webm")}
    )
    assert r.status_code == 413


def test_voz_aparece_na_saude(cliente):
    corpo = cliente.get("/saude").json()
    assert corpo["voz_modelo"]
    assert isinstance(corpo["voz_carregada"], bool)


# --- falar (Piper) -----------------------------------------------------
# Nao sintetizam de verdade: testam os PORTOES e o contrato da rota.
# Carregar uma voz custa segundos e ~200MB — nao e coisa pra suite.

def test_texto_vazio_da_400(cliente):
    assert cliente.post("/voz/falar", json={"texto": "   "}).status_code == 400


def test_texto_gigante_e_recusado(cliente):
    r = cliente.post("/voz/falar", json={"texto": "a" * 4001})
    assert r.status_code == 413


def test_voz_inexistente_explica_como_baixar(cliente):
    """Erro que nao diz o que fazer e so frustracao."""
    r = cliente.post("/voz/falar", json={"texto": "oi", "voz": "nao_existe"})
    assert r.status_code == 503
    assert "download_voices" in r.json()["detail"]


def test_saude_lista_as_vozes_baixadas(cliente):
    corpo = cliente.get("/saude").json()
    assert isinstance(corpo["fala_vozes"], list)
    assert corpo["fala_padrao"]


# --- sessão ------------------------------------------------------------
# A IVE de vários turnos, por HTTP. O motor é o MotorRoteiro do conftest:
# nada de API. O que se prova é a costura — códigos, SSE, reconexão.

import json  # noqa: E402
import time  # noqa: E402

from conftest import chamadas, texto  # noqa: E402

from ive import sessao  # noqa: E402

ESCRITA_F2 = ("_teste_rascunho", {"caminho": "clientes_agosto.xlsx", "enderecos": ["F2"]})


def _eventos(cliente, sid, desde=0, cabecalhos=None) -> list[dict]:
    """Lê o SSE até o servidor fechar. Cada item: {"id": n, "data": {...}}."""
    url = f"/sessoes/{sid}/eventos?desde={desde}"
    with cliente.stream("GET", url, headers=cabecalhos or {}) as r:
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("text/event-stream")
        assert r.headers["cache-control"] == "no-store"
        eventos, atual = [], {}
        for linha in r.iter_lines():
            if linha.startswith("id: "):
                atual["id"] = int(linha[4:])
            elif linha.startswith("data: "):
                atual["data"] = json.loads(linha[6:])
            elif linha == "" and atual:
                eventos.append(atual)
                atual = {}
        return eventos


def _esperar_pergunta(sid, prazo=5.0) -> dict:
    s, n, fim = sessao.obter(sid), 0, time.monotonic() + prazo
    while time.monotonic() < fim:
        novos, _ = s.eventos_desde(n, espera=0.5)
        for e in novos:
            if e["tipo"] == "pergunta":
                return e["pergunta"]
        n += len(novos)
    raise AssertionError("nenhuma pergunta no prazo")


def test_sessao_ponta_a_ponta(cliente, roteiro):
    roteiro(texto("olá"))
    r = cliente.post("/sessoes", json={})
    assert r.status_code == 201
    sid = r.json()["id"]
    assert cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "oi"}).status_code == 202
    ev = _eventos(cliente, sid)
    assert [e["id"] for e in ev] == list(range(len(ev)))
    assert ev[-1]["data"]["estado"] == "pronta"
    assert any(e["data"]["tipo"] == "resposta" for e in ev)
    assert cliente.delete(f"/sessoes/{sid}").status_code == 204


def test_reconexao_continua_de_onde_parou(cliente, roteiro):  # Review Focus 3
    roteiro(texto("olá"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "oi"})
    todos = _eventos(cliente, sid)  # rodando, resposta, pronta: ids 0, 1, 2
    # Last-Event-ID ganha do ?desde: o navegador manda o último que viu
    ev = _eventos(cliente, sid, desde=0, cabecalhos={"Last-Event-ID": "0"})
    assert [e["id"] for e in ev] == [e["id"] for e in todos[1:]]
    assert ev[0]["id"] == 1
    cliente.delete(f"/sessoes/{sid}")


def test_last_event_id_invalido_da_400(cliente, roteiro):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    r = cliente.get(f"/sessoes/{sid}/eventos", headers={"Last-Event-ID": "abc"})
    assert r.status_code == 400
    cliente.delete(f"/sessoes/{sid}")


def test_motor_invalido_da_503(cliente):
    assert cliente.post("/sessoes", json={"motor": "gpt"}).status_code == 503


@pytest.mark.parametrize("metodo,rota", [
    ("post", "/sessoes/naoexiste/mensagens"),
    ("get", "/sessoes/naoexiste/eventos"),
    ("post", "/sessoes/naoexiste/respostas"),
    ("post", "/sessoes/naoexiste/parar"),
    ("delete", "/sessoes/naoexiste"),
])
def test_sessao_inexistente_da_404(cliente, metodo, rota):
    corpo = {"texto": "oi", "pergunta": 1, "aprovado": True}
    kwargs = {"json": corpo} if metodo == "post" else {}
    assert getattr(cliente, metodo)(rota, **kwargs).status_code == 404


def test_anexo_em_sessao_inexistente_da_404(cliente):
    r = cliente.post("/sessoes/naoexiste/anexos",
                     files={"arquivo": ("nota.pdf", b"x", "application/pdf")})
    assert r.status_code == 404


def test_mensagem_vazia_da_400(cliente, roteiro):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    assert cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "  "}).status_code == 400
    cliente.delete(f"/sessoes/{sid}")


def test_responder_pergunta_que_nao_existe_da_409(cliente, roteiro):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    r = cliente.post(f"/sessoes/{sid}/respostas", json={"pergunta": 7, "aprovado": True})
    assert r.status_code == 409
    cliente.delete(f"/sessoes/{sid}")


def test_pergunta_respondida_por_http(cliente, roteiro, rascunho_falso):
    plano_f = {"entendimento": "marcar", "tamanho": "1", "limites": [],
               "precisa_do_usuario": [],
               "passos": [{"descricao": "marcar", "ferramenta": "_teste_rascunho",
                           "alvo": "clientes_agosto.xlsx", "faixa": "F2",
                           "reversivel": True}]}
    roteiro(chamadas(("propor_plano", plano_f)), chamadas(ESCRITA_F2), texto("feito"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "marca"})
    p = _esperar_pergunta(sid)

    # ocupada enquanto espera a pessoa
    assert cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "e aí?"}).status_code == 409
    # aprovar plano sem modo é pedido malformado
    sem_modo = {"pergunta": p["id"], "aprovado": True}
    assert cliente.post(f"/sessoes/{sid}/respostas", json=sem_modo).status_code == 400
    com_modo = {**sem_modo, "modo": "automatico"}
    assert cliente.post(f"/sessoes/{sid}/respostas", json=com_modo).status_code == 204

    ev = _eventos(cliente, sid)
    assert ev[-1]["data"]["estado"] == "pronta"
    assert len(rascunho_falso.chamadas) == 1
    cliente.delete(f"/sessoes/{sid}")


def test_parar_por_http(cliente, roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("nunca"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "marca"})
    _esperar_pergunta(sid)
    assert cliente.post(f"/sessoes/{sid}/parar").status_code == 204
    ev = _eventos(cliente, sid)
    assert ev[-1]["data"]["estado"] == "pronta" and rascunho_falso.chamadas == []
    cliente.delete(f"/sessoes/{sid}")


def test_anexo_por_http(cliente, roteiro, dados_tmp):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    r = cliente.post(f"/sessoes/{sid}/anexos",
                     files={"arquivo": ("nota.pdf", b"%PDF-1.4", "application/pdf")})
    assert r.status_code == 201 and r.json()["caminho"] == f"anexos/{sid}/nota.pdf"
    r = cliente.post(f"/sessoes/{sid}/anexos",
                     files={"arquivo": ("virus.exe", b"MZ", "application/octet-stream")})
    assert r.status_code == 415
    cliente.delete(f"/sessoes/{sid}")


def test_anexo_grande_da_413_sem_ler_tudo(cliente, roteiro, dados_tmp, monkeypatch):
    roteiro()
    monkeypatch.setattr("ive.config.MAX_ANEXO_MB", 1)
    sid = cliente.post("/sessoes", json={}).json()["id"]
    r = cliente.post(f"/sessoes/{sid}/anexos",
                     files={"arquivo": ("nota.pdf", b"x" * (2 * 1024 * 1024), "application/pdf")})
    assert r.status_code == 413
    cliente.delete(f"/sessoes/{sid}")


def test_delete_encerra_e_some(cliente, roteiro):
    roteiro()
    sid = cliente.post("/sessoes", json={}).json()["id"]
    assert cliente.delete(f"/sessoes/{sid}").status_code == 204
    assert cliente.post(f"/sessoes/{sid}/parar").status_code == 404
