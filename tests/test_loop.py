"""
Testes do loop: turnos, plano, contrato e PARAR.

Nenhum chama a API. O MotorRoteiro (tests/conftest.py) faz o papel do
Claude com respostas escritas de antemão — e confere, a cada ida, se o
histórico montado pelo loop seria aceito pela API de verdade.

    python -m pytest -q
"""

import json
import threading

import pytest
from conftest import chamadas, texto

from ive import aprovacao, logdb, loop

PLANO_F = {
    "entendimento": "marcar conferido na coluna F",
    "passos": [{"descricao": "marcar", "ferramenta": "_teste_rascunho",
                "alvo": "clientes_agosto.xlsx", "faixa": "F2:F9", "reversivel": True}],
    "tamanho": "2 células",
    "limites": [],
    "precisa_do_usuario": [],
}
ESCRITA_F2 = ("_teste_rascunho", {"caminho": "clientes_agosto.xlsx", "enderecos": ["F2"]})
ESCRITA_F3 = ("_teste_rascunho", {"caminho": "clientes_agosto.xlsx", "enderecos": ["F3"]})


def espiao(aprovar: bool):
    """Um portão que anota cada pedido e responde sempre igual."""
    vistos = []

    def portao(pedido):
        vistos.append(pedido)
        return aprovacao.Decisao(aprovar, "espião")

    return portao, vistos


def decidir(aprovado: bool, modo: str = "", motivo: str = ""):
    return lambda _plano: aprovacao.DecisaoPlano(aprovado, modo, motivo)


def resultados(motor) -> list[dict]:
    """Todo tool_result que o modelo recebeu, na ordem."""
    return [b for msg in motor.vistos[-1] if msg["role"] == "user"
            and isinstance(msg["content"], list)
            for b in msg["content"] if b.get("type") == "tool_result"]


# --- conversa e memória ------------------------------------------------

def test_conversa_sem_plano_responde_direto(roteiro):
    roteiro(texto("olá"))
    assert loop.Tarefa().turno("oi")["resposta"] == "olá"


def test_segundo_turno_lembra_do_primeiro(roteiro):
    m = roteiro(texto("r1"), texto("r2"))
    t = loop.Tarefa()
    t.turno("a")
    t.turno("b")
    assert "'content': 'a" in str(m.vistos[-1]) and "r1" in str(m.vistos[-1])


def test_cardapio_oferece_o_plano(roteiro):
    m = roteiro(texto("olá"))
    loop.Tarefa().turno("oi")
    assert "propor_plano" in [f["name"] for f in m.cardapios[0]]


def test_rodar_continua_sendo_um_turno_so(roteiro):
    roteiro(texto("olá"))
    assert loop.rodar("oi")["resposta"] == "olá"


def test_resposta_truncada_nao_quebra_o_turno_seguinte(roteiro):
    from ive.motores.base import Resposta
    cortada = Resposta(texto="pela met", parada="truncado", detalhe="teto",
                       bruto=[{"type": "text", "text": "pela met"}])
    roteiro(cortada, texto("agora foi"))
    t = loop.Tarefa()
    assert t.turno("a")["status"] == "truncado"
    assert t.turno("tenta de novo")["resposta"] == "agora foi"  # histórico válido


# --- o contrato --------------------------------------------------------

def test_rascunho_sem_plano_pergunta_fora_do_plano(roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("não deu"))
    portao, vistos = espiao(False)
    loop.Tarefa(portao=portao).turno("marca F2")
    assert [p.tipo for p in vistos] == ["fora_do_plano"]
    assert rascunho_falso.chamadas == []


def test_plano_aprovado_no_automatico_escreve_sem_perguntar(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("feito"))
    portao, vistos = espiao(False)
    t = loop.Tarefa(portao=portao, decidir_plano=decidir(True, "automatico"))
    assert t.turno("marca F2")["resposta"] == "feito"
    assert vistos == []
    assert len(rascunho_falso.chamadas) == 1
    assert t.modo == "automatico" and t.plano is not None


def test_passo_a_passo_pergunta_uma_vez_por_passo(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2),
            chamadas(ESCRITA_F3), texto("feito"))
    portao, vistos = espiao(True)
    loop.Tarefa(portao=portao, decidir_plano=decidir(True, "passo_a_passo")).turno("marca")
    assert [(p.tipo, p.passo.numero) for p in vistos] == [("passo", 1)]
    assert len(rascunho_falso.chamadas) == 2


def test_trocar_o_modo_vale_para_o_plano_em_andamento(roteiro, rascunho_falso):
    """Quem se assusta e troca para passo a passo espera ser perguntado JÁ."""
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("feito"),
            chamadas(ESCRITA_F3), texto("feito"))
    portao, vistos = espiao(True)
    t = loop.Tarefa(portao=portao, decidir_plano=decidir(True, "automatico"))
    t.turno("marca F2")
    assert vistos == []
    t.trocar_modo("passo_a_passo")
    t.turno("marca F3")
    assert [p.tipo for p in vistos] == ["passo"]


def test_trocar_o_modo_sem_plano_nao_libera_nada(roteiro, rascunho_falso):
    roteiro(chamadas(ESCRITA_F2), texto("parei"))
    portao, vistos = espiao(False)
    t = loop.Tarefa(portao=portao, decidir_plano=decidir(True, "automatico"))
    t.trocar_modo("automatico")
    t.turno("marca")
    assert [p.tipo for p in vistos] == ["fora_do_plano"] and rascunho_falso.chamadas == []


def test_plano_e_escrita_no_mesmo_lote(roteiro, rascunho_falso):
    """A escrita que vem no MESMO lote do plano é julgada pelo plano recém-aprovado."""
    roteiro(chamadas(("propor_plano", PLANO_F), ESCRITA_F2), texto("feito"))
    portao, vistos = espiao(False)
    loop.Tarefa(portao=portao, decidir_plano=decidir(True, "automatico")).turno("marca")
    assert vistos == [] and len(rascunho_falso.chamadas) == 1


def test_escrita_fora_da_faixa_volta_a_perguntar(roteiro, rascunho_falso):
    fora = ("_teste_rascunho", {"caminho": "clientes_agosto.xlsx", "enderecos": ["G2"]})
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(fora), texto("parei"))
    portao, vistos = espiao(False)
    loop.Tarefa(portao=portao, decidir_plano=decidir(True, "automatico")).turno("marca")
    assert [p.tipo for p in vistos] == ["fora_do_plano"]
    assert rascunho_falso.chamadas == []


def test_plano_recusado_barra_a_escrita(roteiro, rascunho_falso):
    m = roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("ok"))
    t = loop.Tarefa(decidir_plano=decidir(False, motivo="coluna errada"))
    t.turno("marca")
    assert rascunho_falso.chamadas == [] and t.plano is None
    assert "coluna errada" in resultados(m)[0]["content"]


def test_sem_decidir_plano_o_padrao_recusa(roteiro, rascunho_falso):
    m = roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("ok"))
    loop.Tarefa().turno("marca")
    assert rascunho_falso.chamadas == []
    assert "não aprovou" in resultados(m)[0]["content"]


def test_modo_desconhecido_vale_como_recusa(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("ok"))
    t = loop.Tarefa(decidir_plano=decidir(True, "turbo"))
    t.turno("marca")
    assert t.plano is None and rascunho_falso.chamadas == []


def test_plano_invalido_volta_como_erro_ao_modelo(roteiro):
    ruim = {**PLANO_F, "passos": [{**PLANO_F["passos"][0], "ferramenta": "enviar_email"}]}
    m = roteiro(chamadas(("propor_plano", ruim)), texto("corrigindo"))
    assert loop.Tarefa().turno("marca")["resposta"] == "corrigindo"
    r = resultados(m)[0]
    assert r["is_error"] is True and "enviar_email" in r["content"]


def test_plano_sem_passos_nao_pede_aprovacao(roteiro):
    vazio = {**PLANO_F, "passos": [], "limites": [
        {"o_que": "ouvir o áudio", "categoria": "falta_mao"}]}
    m = roteiro(chamadas(("propor_plano", vazio)), texto("não consigo ouvir"))
    pedidos, vistos = [], []
    t = loop.Tarefa(decidir_plano=lambda p: pedidos.append(p),
                    ao_plano=vistos.append)
    t.turno("transcreve o áudio")
    assert pedidos == [] and len(vistos) == 1 and t.plano is None
    assert "Plano registrado" in resultados(m)[0]["content"]


def test_mundo_sem_plano_vai_ao_portao_como_mundo(roteiro, mundo_falso):
    roteiro(chamadas(("_teste_mundo", {})), texto("tocando"))
    portao, vistos = espiao(True)
    loop.Tarefa(portao=portao).turno("toca algo")
    assert [p.tipo for p in vistos] == ["mundo"] and len(mundo_falso.chamadas) == 1


def test_decisoes_vao_para_o_log(roteiro, rascunho_falso):
    roteiro(chamadas(("propor_plano", PLANO_F)), chamadas(ESCRITA_F2), texto("ok"))
    portao, _ = espiao(True)
    r = loop.Tarefa(portao=portao, decidir_plano=decidir(True, "passo_a_passo"),
                    sessao="s1").turno("marca")
    d = logdb.detalhe(r["execucao_id"])
    assert d["sessao"] == "s1"
    assert [(x["tipo"], x["aprovado"]) for x in d["decisoes"]] == [("plano", 1), ("passo", 1)]
    assert json.loads(d["decisoes"][0]["dados"])["entendimento"] == PLANO_F["entendimento"]


# --- PARAR ---------------------------------------------------------------

def test_parar_no_meio_do_lote_e_continuar(roteiro):  # Review Focus 1
    m = roteiro(chamadas(("listar_arquivos", {}), ("listar_arquivos", {})), texto("ok"))
    parar = threading.Event()
    t = loop.Tarefa(parar=parar, ao_vivo=lambda s: parar.set() if "→" in s else None)
    r = t.turno("lista")
    assert r["status"] == "parado" and r["resposta"] == "Parei a pedido da pessoa."
    parar.clear()
    assert t.turno("e agora?")["resposta"] == "ok"  # o roteiro já validou o histórico
    segunda = resultados(m)[1]
    assert "Parado pela pessoa" in segunda["content"] and segunda["is_error"] is True


def test_parar_antes_de_ir_ao_modelo(roteiro):
    m = roteiro(texto("ok"))
    parar = threading.Event()
    parar.set()
    t = loop.Tarefa(parar=parar)
    assert t.turno("a")["status"] == "parado" and m.vistos == []
    parar.clear()
    assert t.turno("b")["resposta"] == "ok"


def test_erro_interno_no_lote_nao_estraga_a_conversa(roteiro, mundo_falso):
    # Um defeito no meio do lote (portão com bug, banco de log travado)
    # derruba o turno — mas o pedido de ferramenta tem que ficar com
    # resposta, senão toda mensagem seguinte leva 400 da API.
    m = roteiro(chamadas(("listar_arquivos", {}), ("_teste_mundo", {})), texto("ok"))

    def portao_quebrado(pedido):
        raise RuntimeError("portão quebrou")

    t = loop.Tarefa(portao=portao_quebrado)
    with pytest.raises(RuntimeError):
        t.turno("lista e toca")
    assert t.turno("e agora?")["resposta"] == "ok"  # o roteiro já validou o histórico
    lido, quebrado = resultados(m)[:2]
    assert lido["is_error"] is False  # o que já tinha rodado mantém o resultado de verdade
    assert quebrado["is_error"] is True and "erro interno" in quebrado["content"]
    assert mundo_falso.chamadas == []


# --- o prompt ------------------------------------------------------------

def test_prompt_ensina_a_planejar_e_lembra_da_conversa():
    from ive import config
    assert "propor_plano" in config.PROMPT_SISTEMA
    assert "[rascunho]" in config.PROMPT_SISTEMA and "[mundo]" in config.PROMPT_SISTEMA
    assert "Cada tarefa começa do zero" not in config.PROMPT_SISTEMA
    assert "Dentro de uma conversa você lembra" in config.PROMPT_SISTEMA


def test_o_modelo_sabe_que_dia_e_hoje_e_ouve_uma_vez_so(roteiro, monkeypatch):
    """Sem a data, "desse mês" virou agosto em dezembro."""
    from datetime import date

    from ive import loop
    dia = [date(2026, 12, 18)]
    monkeypatch.setattr(loop, "_hoje", lambda: dia[0])
    motor = roteiro(texto("oi"), texto("oi"), texto("oi"))
    t = loop.Tarefa()
    t.turno("a")
    assert "sexta-feira, 18 de dezembro de 2026" in str(motor.vistos[0])
    t.turno("b")
    assert str(motor.vistos[1]).count("Hoje é") == 1
    dia[0] = date(2026, 12, 19)  # a janela ficou aberta de um dia para o outro
    t.turno("c")
    assert "sábado, 19 de dezembro de 2026" in str(motor.vistos[2])
