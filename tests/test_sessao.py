"""
Testes da sessão: a tarefa rodando em segundo plano, esperando a pessoa.

Aqui tem thread de verdade. Por isso toda espera tem prazo: um teste que
trava é pior que um que falha, porque não diz nada.

    python -m pytest -q
"""

import threading
import time

import pytest
from conftest import chamadas, texto

from ive import sessao
from ive.tools import excel

PLANO_F = {
    "entendimento": "marcar conferido na coluna F",
    "passos": [{"descricao": "marcar", "ferramenta": "_teste_rascunho",
                "alvo": "clientes_agosto.xlsx", "faixa": "F2:F9", "reversivel": True}],
    "tamanho": "1 célula",
    "limites": [],
    "precisa_do_usuario": [],
}
ESCRITA_F2 = ("_teste_rascunho", {"caminho": "clientes_agosto.xlsx", "enderecos": ["F2"]})


def _ate_terminar(s, desde=0, prazo=5.0) -> list[dict]:
    """Junta os eventos até a sessão dizer que terminou — e espera a thread."""
    fim = time.monotonic() + prazo
    eventos, n = [], desde
    while time.monotonic() < fim:
        novos, terminou = s.eventos_desde(n, espera=0.5)
        eventos += novos
        if novos:
            n = novos[-1]["n"] + 1
        if terminou:
            if s._thread is not None:
                s._thread.join(prazo)  # nada de thread solta mexendo no log depois
            return eventos
    raise AssertionError("a sessão não terminou no prazo")


def _esperar(s, tipo, desde=0, prazo=5.0) -> dict:
    """O primeiro evento deste tipo, a partir de `desde`."""
    fim = time.monotonic() + prazo
    n = desde
    while time.monotonic() < fim:
        novos, _ = s.eventos_desde(n, espera=0.5)
        for e in novos:
            if e["tipo"] == tipo:
                return e
        if novos:
            n = novos[-1]["n"] + 1
    raise AssertionError(f"nenhum evento '{tipo}' no prazo")


# --- turnos --------------------------------------------------------------

def test_turno_simples(roteiro):
    roteiro(texto("olá"))
    s = sessao.Sessao()
    s.mandar("oi")
    ev = _ate_terminar(s)
    assert ev[0].items() >= {"n": 0, "tipo": "pedido", "texto": "oi"}.items()
    assert ev[1].items() >= {"n": 1, "tipo": "estado", "estado": "rodando"}.items()
    assert ev[-1]["tipo"] == "estado" and ev[-1]["estado"] == "pronta"
    resposta = next(e for e in ev if e["tipo"] == "resposta")
    assert resposta["resultado"]["resposta"] == "olá"
    assert [e["n"] for e in ev] == list(range(len(ev)))


def test_segundo_turno_continua_a_conversa(roteiro):
    m = roteiro(texto("r1"), texto("r2"))
    s = sessao.Sessao()
    s.mandar("a")
    n = len(_ate_terminar(s))
    s.mandar("b")
    _ate_terminar(s, desde=n)
    assert "r1" in str(m.vistos[-1])


def test_erro_vira_evento_e_a_sessao_volta_a_ficar_pronta(roteiro):
    roteiro()  # roteiro vazio: o motor falha na primeira ida
    s = sessao.Sessao()
    s.mandar("oi")
    ev = _ate_terminar(s)
    assert any(e["tipo"] == "erro" for e in ev) and s.estado == "pronta"


def test_mandar_durante_turno_da_ocupada(roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("x"))
    s = sessao.Sessao()
    s.mandar("marca")
    _esperar(s, "pergunta")
    assert s.estado == "esperando_voce"
    with pytest.raises(sessao.SessaoOcupada):
        s.mandar("outra coisa")
    s.parar()
    _ate_terminar(s)


# --- perguntas -----------------------------------------------------------

def test_plano_espera_a_pessoa_e_segue(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("feito"))
    s = sessao.Sessao()
    s.mandar("marca F2")
    p = _esperar(s, "pergunta")["pergunta"]
    assert p["categoria"] == "plano"
    assert p["plano"]["entendimento"] == PLANO_F["entendimento"]
    s.responder(p["id"], True, "automatico")
    ev = _ate_terminar(s)
    assert len(rascunho_falso.chamadas) == 1
    assert {"tipo": "pergunta_respondida", "id": p["id"], "aprovado": True}.items() \
        <= next(e for e in ev if e["tipo"] == "pergunta_respondida").items()


def test_plano_vai_para_a_tela_antes_da_pergunta(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), texto("ok"))
    s = sessao.Sessao()
    s.mandar("marca")
    pergunta = _esperar(s, "pergunta")
    plano = _esperar(s, "plano")
    assert plano["n"] < pergunta["n"]
    s.responder(pergunta["pergunta"]["id"], False, motivo="não")
    _ate_terminar(s)


def test_ferramenta_avisa_quando_comeca_e_quando_termina(roteiro, mundo_falso):
    """É o que acende o rosto da IVE: focada só com a ferramenta em uso."""
    roteiro(chamadas(("_teste_mundo", {})), texto("feito"))
    s = sessao.Sessao(permitir=["_teste_mundo"])
    s.mandar("faz")
    uso = [(e["nome"], e["fase"]) for e in _ate_terminar(s) if e["tipo"] == "ferramenta"]
    assert uso == [("_teste_mundo", "comecou"), ("_teste_mundo", "terminou")]


def test_ferramenta_que_falha_tambem_termina(roteiro):
    roteiro(chamadas(("ler_planilha", {"caminho": "nao_existe.xlsx"})), texto("não achei"))
    s = sessao.Sessao()
    s.mandar("lê")
    assert [e["fase"] for e in _ate_terminar(s) if e["tipo"] == "ferramenta"] == ["comecou", "terminou"]


def test_ferramenta_diz_qual_passo_do_plano_esta_fazendo(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("feito"))
    s = sessao.Sessao()
    s.mandar("marca")
    s.responder(_esperar(s, "pergunta")["pergunta"]["id"], True, "automatico")
    uso = [(e["fase"], e["passo"]) for e in _ate_terminar(s) if e["tipo"] == "ferramenta"]
    assert uso == [("comecou", 1), ("terminou", 1)]


def test_pedido_vai_como_a_pessoa_escreveu_sem_a_lista_de_anexos(roteiro, dados_tmp):
    """A outra tela mostra o pedido, e não o texto montado para o modelo."""
    roteiro(texto("ok"))
    s = sessao.Sessao()
    s.anexar("nota.txt", b"x")
    s.mandar("lê isso")
    assert _esperar(s, "pedido")["texto"] == "lê isso"
    _ate_terminar(s)


def test_quem_segue_continua_ouvindo_entre_um_turno_e_outro(roteiro):
    roteiro(texto("r1"), texto("r2"))
    s = sessao.Sessao()
    s.mandar("um")
    n = len(_ate_terminar(s))
    novos, acabou = s.eventos_desde(n, espera=0.05, seguir=True)
    assert novos == [] and not acabou  # parada, mas a conversa não acabou
    s.mandar("dois")
    novos, _ = s.eventos_desde(n, espera=2, seguir=True)
    assert novos[0]["tipo"] == "pedido"
    _ate_terminar(s, desde=n)
    s.encerrar()
    assert s.eventos_desde(10_000, espera=2, seguir=True) == ([], True)


def test_plano_e_recusa_nao_contam_como_ferramenta(roteiro, rascunho_falso, mundo_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), texto("ok"))
    s = sessao.Sessao()
    s.mandar("faz")
    s.responder(_esperar(s, "pergunta")["pergunta"]["id"], aprovado=False)
    assert not [e for e in _ate_terminar(s) if e["tipo"] == "ferramenta"]


def test_plano_aprovado_sem_modo_e_erro(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), texto("ok"))
    s = sessao.Sessao()
    s.mandar("marca")
    p = _esperar(s, "pergunta")["pergunta"]
    with pytest.raises(ValueError):
        s.responder(p["id"], True)
    assert s.estado == "esperando_voce"  # a pergunta continua de pé
    s.parar()
    _ate_terminar(s)


def test_responder_pergunta_que_nao_existe(roteiro):
    roteiro()
    with pytest.raises(LookupError):
        sessao.Sessao().responder(99, True)


def test_mundo_liberado_pela_interface_nao_pergunta(roteiro, mundo_falso):
    roteiro(chamadas(("_teste_mundo", {})), texto("tocando"))
    s = sessao.Sessao(permitir=["_teste_mundo"])
    s.mandar("toca")
    ev = _ate_terminar(s)
    assert not any(e["tipo"] == "pergunta" for e in ev)
    assert len(mundo_falso.chamadas) == 1


def test_escrita_fora_do_plano_pergunta_com_a_categoria(roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("ok"))
    s = sessao.Sessao(permitir=["_teste_rascunho"])  # a lista não vale para rascunho
    s.mandar("marca")
    p = _esperar(s, "pergunta")["pergunta"]
    assert p["categoria"] == "fora_do_plano" and "fora do plano" in p["resumo"]
    s.responder(p["id"], True)
    _ate_terminar(s)
    assert len(rascunho_falso.chamadas) == 1


# --- PARAR e encerrar ------------------------------------------------------

def test_parar_com_pergunta_pendente_nega_e_termina(roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("nunca chega aqui"))
    s = sessao.Sessao()
    s.mandar("marca")
    _esperar(s, "pergunta")
    s.parar()
    ev = _ate_terminar(s)
    assert rascunho_falso.chamadas == []
    assert next(e for e in ev if e["tipo"] == "resposta")["resultado"]["status"] == "parado"
    assert s.estado == "pronta"


def test_depois_de_parar_o_proximo_turno_roda(roteiro):
    roteiro(texto("de novo"))
    s = sessao.Sessao()
    s.parar()  # apertou PARAR com nada rodando
    s.mandar("oi")
    ev = _ate_terminar(s)
    assert next(e for e in ev if e["tipo"] == "resposta")["resultado"]["resposta"] == "de novo"


def test_mandar_solta_o_freio_do_excel(roteiro, monkeypatch):
    # Quem solta o freio do Excel é a próxima mensagem da pessoa — não a
    # ferramenta (ela apagaria um PARAR apertado enquanto o Excel abria).
    monkeypatch.setattr(excel, "_parar", threading.Event())
    roteiro(texto("ok"))
    s = sessao.Sessao()
    s.parar()
    assert excel._parar.is_set()
    s.mandar("de novo")
    _ate_terminar(s)
    assert not excel._parar.is_set()


def test_encerrar_com_pergunta_pendente(roteiro, rascunho_falso):  # Review Focus 4
    roteiro(chamadas(ESCRITA_F2), texto("nunca chega aqui"))
    s = sessao.Sessao()
    s.mandar("marca")
    _esperar(s, "pergunta")
    s.encerrar()
    _ate_terminar(s)
    assert not s._thread.is_alive()
    assert s.estado == "encerrada" and rascunho_falso.chamadas == []
    with pytest.raises(sessao.SessaoOcupada):
        s.mandar("ainda está aí?")


def test_criar_obter_encerrar(roteiro):
    roteiro()
    s = sessao.criar()
    assert sessao.obter(s.id) is s and len(s.id) == 12
    sessao.encerrar(s.id)
    with pytest.raises(KeyError):
        sessao.obter(s.id)
    with pytest.raises(KeyError):
        sessao.encerrar(s.id)


# --- anexos --------------------------------------------------------------

@pytest.mark.parametrize("nome,esperado", [
    ("Relatório final (1).pdf", "Relatório final (1).pdf"),
    ("..\\..\\x.pdf", "x.pdf"),
    ("../../x.pdf", "x.pdf"),
    ("C:\\Users\\fulano\\x.pdf", "x.pdf"),
])
def test_anexo_com_nome_estranho(roteiro, dados_tmp, nome, esperado):  # Review Focus 5
    roteiro()
    s = sessao.Sessao()
    assert s.anexar(nome, b"x") == f"anexos/{s.id}/{esperado}"
    assert (dados_tmp / "anexos" / s.id / esperado).read_bytes() == b"x"


@pytest.mark.parametrize("nome", ["nota.xml", "foto.png", "sem_extensao", "virus.exe", ""])
def test_anexo_de_tipo_fora_da_lista(roteiro, dados_tmp, nome):
    roteiro()
    with pytest.raises(sessao.AnexoRecusado) as e:
        sessao.Sessao().anexar(nome, b"x")
    assert e.value.status == 415


@pytest.mark.parametrize("nome", ["x.pdf:escondido.pdf", "a<b.pdf", "a|b.pdf"])
def test_anexo_com_caractere_proibido_no_windows(roteiro, dados_tmp, nome):
    roteiro()
    with pytest.raises(sessao.AnexoRecusado) as e:
        sessao.Sessao().anexar(nome, b"x")
    assert e.value.status == 400


def test_anexo_com_mesmo_nome_substitui(roteiro, dados_tmp):
    roteiro()
    s = sessao.Sessao()
    s.anexar("nota.pdf", b"velho")
    caminho = s.anexar("nota.pdf", b"novo")
    assert (dados_tmp / caminho).read_bytes() == b"novo"


def test_anexo_vazio_recusado(roteiro, dados_tmp):
    roteiro()
    with pytest.raises(sessao.AnexoRecusado) as e:
        sessao.Sessao().anexar("nota.pdf", b"")
    assert e.value.status == 400


def test_anexo_grande_demais(roteiro, dados_tmp, monkeypatch):
    roteiro()
    monkeypatch.setattr("ive.config.MAX_ANEXO_MB", 1)
    with pytest.raises(sessao.AnexoRecusado) as e:
        sessao.Sessao().anexar("nota.pdf", b"x" * (1024 * 1024 + 1))
    assert e.value.status == 413


def test_anexo_entra_na_proxima_mensagem(roteiro, dados_tmp):
    m = roteiro(texto("vi a nota"), texto("ok"))
    s = sessao.Sessao()
    caminho = s.anexar("nota.pdf", b"%PDF-1.4")
    s.mandar("lê a nota")
    n = len(_ate_terminar(s))
    assert caminho in str(m.vistos[0])
    s.mandar("e agora?")
    _ate_terminar(s, desde=n)
    assert str(m.vistos[1]).count(caminho) == 1  # só na mensagem em que chegou
