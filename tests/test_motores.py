"""
Testes da troca de motor. Não sobem modelo nenhum — nem a API da Anthropic,
nem o Ollama. Testam a costura, que é onde os erros de verdade moram.

    python -m pytest -q
"""

from types import SimpleNamespace

import httpx
import pytest

from ive import config, motores, registry
from ive.motores import ErroDeMotor
from ive.motores.local import MotorLocal
from ive.tools import arquivos, planilha  # noqa: F401  (registra o cardápio)


def test_motor_desconhecido_falha_com_as_opcoes():
    with pytest.raises(ErroDeMotor) as e:
        motores.escolher("gpt")
    assert "anthropic" in str(e.value) and "local" in str(e.value)


def test_motor_sem_chave_explica_o_que_fazer(monkeypatch):
    monkeypatch.setattr("ive.config.API_KEY", "")
    with pytest.raises(ErroDeMotor) as e:
        motores.escolher("anthropic")
    assert ".env" in str(e.value)


def test_ollama_fora_do_ar_falha_cedo(monkeypatch):
    """Melhor falhar na largada do que no meio da tarefa."""
    monkeypatch.setattr("ive.config.OLLAMA_URL", "http://127.0.0.1:59999")
    with pytest.raises(ErroDeMotor) as e:
        motores.escolher("local")
    assert "Ollama" in str(e.value)


# --- escolha do modelo -------------------------------------------------

def test_modelo_local_pedido_e_o_que_roda(monkeypatch, ollama):
    monkeypatch.setattr("ive.config.MODELO_LOCAL", "qwen3:4b")
    ollama("qwen3:4b", "qwen3:4b-instruct")
    motor = motores.escolher("local", "qwen3:4b-instruct")
    # a descrição é o que vai para o log: tem que ser o modelo usado
    assert motor.descricao == "local · qwen3:4b-instruct"


def test_modelo_local_pedido_tem_que_ser_o_nome_exato(monkeypatch, ollama):
    """Ter o irmão de mesma família não serve: o Ollama daria 404 no meio da tarefa."""
    monkeypatch.setattr("ive.config.MODELO_LOCAL", "qwen3:4b")
    ollama("qwen3:4b")
    with pytest.raises(ErroDeMotor) as e:
        motores.escolher("local", "qwen3:4b-instruct")
    assert "ollama pull qwen3:4b-instruct" in str(e.value)


def test_modelo_padrao_continua_aceitando_a_mesma_familia(monkeypatch, ollama):
    """Há quem tenha só o '-instruct' baixado e o padrão no .env. Não quebra."""
    monkeypatch.setattr("ive.config.MODELO_LOCAL", "qwen3:4b")
    ollama("qwen3:4b-instruct")
    assert motores.escolher("local").descricao == "local · qwen3:4b"


def test_nuvem_recusa_modelo_que_nao_e_o_configurado(monkeypatch):
    """O nome vem do navegador. Outro modelo é outro preço, na conta do dono."""
    monkeypatch.setattr("ive.config.API_KEY", "sk-ant-teste-falsa")
    monkeypatch.setattr("ive.config.MODELO", "claude-configurado")
    with pytest.raises(ErroDeMotor) as e:
        motores.escolher("anthropic", "claude-mais-caro")
    assert "claude-mais-caro" in str(e.value) and "claude-configurado" in str(e.value)


def test_nuvem_aceita_o_modelo_configurado_pelo_nome(monkeypatch):
    monkeypatch.setattr("ive.config.API_KEY", "sk-ant-teste-falsa")
    monkeypatch.setattr("ive.config.MODELO", "claude-configurado")
    motor = motores.escolher("anthropic", "claude-configurado")
    assert motor.descricao == "anthropic · claude-configurado"


# --- tradução do cardápio ----------------------------------------------
# A Anthropic chama de 'input_schema'; o Ollama segue o formato da OpenAI
# e chama de 'parameters'. Se essa tradução escorregar, o modelo local
# recebe ferramenta sem schema e erra todos os argumentos.

def test_traducao_preserva_todo_o_cardapio():
    original = registry.especificacao_para_api()
    traduzido = MotorLocal._traduzir_cardapio(original)
    assert len(traduzido) == len(original)
    assert {t["function"]["name"] for t in traduzido} == \
           {o["name"] for o in original}


def test_traducao_preserva_o_schema_intacto():
    original = registry.especificacao_para_api()
    traduzido = MotorLocal._traduzir_cardapio(original)
    por_nome = {t["function"]["name"]: t["function"] for t in traduzido}

    for spec in original:
        fn = por_nome[spec["name"]]
        assert fn["parameters"] == spec["input_schema"]
        assert fn["description"] == spec["description"]
        assert fn["parameters"]["type"] == "object"


def test_traducao_usa_o_envelope_que_o_ollama_espera():
    traduzido = MotorLocal._traduzir_cardapio(registry.especificacao_para_api())
    assert all(t["type"] == "function" for t in traduzido)
    # 'input_schema' é nome da Anthropic e não pode vazar pro lado de cá.
    assert all("input_schema" not in t["function"] for t in traduzido)


# --- vários turnos ---------------------------------------------------------
# A API recusa com 400 dois turnos 'user' seguidos. Quando a pessoa fala de
# novo e o histórico já termina na vez dela (resultado de ferramenta, ou um
# turno que parou no meio), o texto novo entra NA MESMA mensagem.

def test_anotar_pedido_junta_com_turno_user_pendente(monkeypatch):
    from ive.motores.nuvem import MotorNuvem
    monkeypatch.setattr("ive.config.API_KEY", "sk-ant-teste-falsa")
    motor = MotorNuvem()  # não chama a rede: só monta o cliente
    historico = [
        {"role": "user", "content": "lista os arquivos"},
        {"role": "assistant", "content": [
            {"type": "tool_use", "id": "t1", "name": "listar_arquivos", "input": {}}]},
        {"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": "t1", "content": "{}"}]},
    ]
    motor.anotar_pedido(historico, "e agora?")
    assert len(historico) == 3
    assert historico[-1]["content"][-1] == {"type": "text", "text": "e agora?"}


def test_anotar_pedido_junta_com_texto_simples(monkeypatch):
    from ive.motores.nuvem import MotorNuvem
    monkeypatch.setattr("ive.config.API_KEY", "sk-ant-teste-falsa")
    historico = MotorNuvem().abrir("a")
    MotorNuvem().anotar_pedido(historico, "b")
    assert historico == [{"role": "user", "content": [
        {"type": "text", "text": "a"}, {"type": "text", "text": "b"}]}]


def test_anotar_pedido_depois_da_resposta_abre_turno_novo(monkeypatch):
    from ive.motores.nuvem import MotorNuvem
    monkeypatch.setattr("ive.config.API_KEY", "sk-ant-teste-falsa")
    historico = [{"role": "user", "content": "oi"},
                 {"role": "assistant", "content": [{"type": "text", "text": "olá"}]}]
    MotorNuvem().anotar_pedido(historico, "tudo bem?")
    assert historico[-1] == {"role": "user", "content": "tudo bem?"}


# --- motor local: a ida ao Ollama ------------------------------------------

class _HttpFalso:
    """Faz o papel do Ollama: guarda o que recebeu, devolve a mensagem dada."""

    def __init__(self, mensagem: dict):
        self._mensagem = mensagem
        self.corpo: dict = {}

    def post(self, url, json):
        self.corpo = json
        return SimpleNamespace(raise_for_status=lambda: None,
                               json=lambda: {"message": self._mensagem})


def _motor_local(mensagem: dict) -> MotorLocal:
    motor = MotorLocal.__new__(MotorLocal)  # pula o __init__, que fala com o Ollama
    motor._url, motor._modelo = "http://falso", "qwen3:4b"
    motor._http = _HttpFalso(mensagem)
    return motor


def test_raciocinio_do_modelo_local_nao_vaza():
    # Medido em 15/12/2026: com think=False o qwen3:4b raciocina assim mesmo,
    # e o texto vem junto da resposta, terminado por </think> sem abertura.
    motor = _motor_local({"role": "assistant",
                          "content": "Okay, the user said oi...\n</think>\n\nOlá! Como posso ajudar?"})
    historico = motor.abrir("oi")
    r = motor.conversar(historico, [])
    assert r.texto == "Olá! Como posso ajudar?"
    # no histórico também não: ele comeria a janela dos próximos turnos
    motor.anotar_resposta(historico, r)
    assert historico[-1]["content"] == "Olá! Como posso ajudar?"


def test_motor_local_pede_janela_maior_que_o_padrao(monkeypatch):
    # O Ollama abre 4096 por padrão, e só o prompt com o cardápio já passa
    # de 2500: o resto da conversa seria cortado sem aviso nenhum.
    monkeypatch.setattr("ive.config.CONTEXTO_LOCAL", 8192, raising=False)
    motor = _motor_local({"role": "assistant", "content": "ok"})
    motor.conversar(motor.abrir("oi"), [])
    assert motor._http.corpo["options"]["num_ctx"] == 8192


def test_motor_local_anota_pedido_como_mensagem_nova():
    # __new__ pula o __init__, que tentaria falar com o Ollama
    motor = MotorLocal.__new__(MotorLocal)
    historico = [{"role": "system", "content": "x"}, {"role": "user", "content": "a"}]
    motor.anotar_pedido(historico, "b")
    assert historico[-1] == {"role": "user", "content": "b"} and len(historico) == 3


# --- quando o Ollama falha ------------------------------------------------
# A frase vai parar numa linha só, na ilha. Nada de endereço nem de inglês.

@pytest.mark.parametrize("resposta,diz", [
    (httpx.ConnectError("[WinError 10061] recusou"), "desligado. Abra o Ollama"),
    (httpx.ReadTimeout("timed out"), "demorou demais"),
    (httpx.Response(500, json={"error": "model requires more system memory"}),
     "não conseguiu responder: model requires more system memory"),
    (httpx.Response(500, text="<html>"), "não conseguiu responder: erro 500"),
    (httpx.Response(400, json={"error": "request (9780 tokens) exceeds the available context size (8192 tokens), try increasing it"}),
     "conversa ficou grande demais"),
])
def test_falha_do_ollama_vira_frase_de_gente(ollama, monkeypatch, resposta, diz):
    from ive.motores.base import ErroDeMotor
    from ive.motores.local import MotorLocal

    def responder(pedido):
        if isinstance(resposta, Exception):
            raise resposta
        return resposta
    # Sem isto o teste procuraria o Ollama de verdade, e só passaria no PC
    # que estivesse com ele aberto.
    ollama(config.MODELO_LOCAL)
    m = MotorLocal()
    m._http = httpx.Client(transport=httpx.MockTransport(responder))
    with pytest.raises(ErroDeMotor) as e:
        m.conversar(m.abrir("oi"), [])
    assert diz in str(e.value)
    assert "http" not in str(e.value)
