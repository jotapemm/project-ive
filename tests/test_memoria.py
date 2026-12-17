"""
Testes da ferramenta de suporte: ver, apagar e esquecer um cliente.

Banco e memória descartáveis. Ninguém digita: a resposta vem do monkeypatch.

    python -m pytest -q
"""

import json

import pytest

from ive import config, logdb, memoria
from ive.tools.historico import consultar_historico


@pytest.fixture
def banco(tmp_path, monkeypatch):
    monkeypatch.setattr("ive.config.BANCO", tmp_path / "teste.sqlite3")
    logdb.inicializar()


@pytest.fixture
def digita(monkeypatch):
    def _digita(texto):
        monkeypatch.setattr("builtins.input", lambda *_: texto)
    return _digita


def receita(codigo, pedido="marca os conferidos", alvo="clientes_{mes}.xlsx"):
    pasta = config.MEMORIA / "receitas"
    pasta.mkdir(parents=True, exist_ok=True)
    (pasta / f"{codigo}.json").write_text(json.dumps({
        "pedidos": [pedido], "acertos": 2, "erros": 1,
        "passos": [{"descricao": "marcar", "ferramenta": "escrever_celulas",
                    "alvo": alvo, "faixa": "F2:F{fim}"}],
        "giros": [{"data": "2026-12-17", "certo": True}]}), encoding="utf-8")


def conversa(pedido, resposta="ok", sessao=None, leu=None):
    eid = logdb.abrir_execucao(pedido, sessao=sessao)
    if leu is not None:
        logdb.registrar_chamada(eid, "ler_planilha", {}, leu)
    logdb.registrar_decisao(eid, "plano", "plano", True, "")
    logdb.fechar_execucao(eid, resposta)
    return eid


def codigos():
    return sorted(p.stem for p in (config.MEMORIA / "receitas").glob("*.json"))


def pedidos():
    return sorted(e["pedido"] for e in logdb.passado())


# --- listar e ver ---------------------------------------------------------

def test_listar_mostra_as_receitas_e_tambem_a_estragada(banco, capsys):
    receita("aaa111")
    (config.MEMORIA / "receitas" / "bbb222.json").write_text("{", encoding="utf-8")
    assert memoria.main(["listar"]) == 0
    saida = capsys.readouterr().out
    assert "aaa111" in saida and "marca os conferidos" in saida
    assert "bbb222" in saida and "ilegível" in saida


def test_listar_sem_nada_nao_quebra(banco, capsys):
    assert memoria.main(["listar"]) == 0
    assert "Nenhuma receita" in capsys.readouterr().out


def test_ver_mostra_os_passos_e_onde_corrigir(banco, capsys):
    receita("aaa111")
    assert memoria.main(["ver", "aaa"]) == 0
    saida = capsys.readouterr().out
    assert "F2:F{fim}" in saida and "aaa111.json" in saida


@pytest.mark.parametrize("codigo", ["zzz", "../receitas/aaa111", "", "a"])
def test_codigo_que_nao_existe_ou_serve_para_duas_e_recusado(banco, digita, codigo):
    receita("aaa111")
    receita("aab222")
    digita("APAGAR")
    assert memoria.main(["apagar", codigo]) == 1
    assert codigos() == ["aaa111", "aab222"]


# --- apagar ------------------------------------------------------------------

def test_apagar_so_com_a_confirmacao_exata(banco, digita):
    receita("aaa111")
    digita("sim")
    assert memoria.main(["apagar", "aaa111"]) == 1
    assert codigos() == ["aaa111"]
    digita("APAGAR")
    assert memoria.main(["apagar", "aaa111"]) == 0
    assert codigos() == []


# --- esquecer -----------------------------------------------------------------

def test_esquecer_apaga_a_conversa_a_receita_e_nada_mais(banco, digita):
    receita("aaa111", pedido="marca o boleto da alfa")
    receita("bbb222")
    conversa("boleto da Alfa")
    conversa("olha a planilha", leu={"amostra": [{"Cliente": "ALFA"}]})
    conversa("boleto da Beta")
    digita("APAGAR")
    assert memoria.main(["esquecer", "Alfa"]) == 0
    assert codigos() == ["bbb222"]
    assert pedidos() == ["boleto da Beta"]
    assert consultar_historico("alfa")["achados"] == []
    with logdb._conectar() as con:
        for tabela in ("chamadas", "decisoes"):
            assert con.execute(f"SELECT COUNT(*) FROM {tabela} WHERE execucao_id NOT IN "
                               "(SELECT id FROM execucoes)").fetchone()[0] == 0


def test_esquecer_leva_a_conversa_inteira_e_nao_so_a_fala_que_cita(banco, digita):
    """"e o CNPJ dele?" não diz o nome, mas a resposta é dado do cliente."""
    conversa("quem é a Alfa?", sessao="s1")
    conversa("e o CNPJ dele?", "12.345.678/0001-90", sessao="s1")
    conversa("outra coisa", sessao="s2")
    digita("APAGAR")
    memoria.main(["esquecer", "Alfa"])
    assert pedidos() == ["outra coisa"]


def test_esquecer_mostra_antes_e_sem_confirmar_nao_apaga(banco, digita, capsys):
    receita("aaa111", pedido="boleto da alfa")
    conversa("boleto da Alfa")
    digita("")
    assert memoria.main(["esquecer", "Alfa"]) == 1
    saida = capsys.readouterr().out
    assert "boleto da Alfa" in saida and "aaa111" in saida
    assert pedidos() == ["boleto da Alfa"] and codigos() == ["aaa111"]


def test_sem_ninguem_para_responder_nao_apaga(banco, monkeypatch):
    def fim(*_):
        raise EOFError
    monkeypatch.setattr("builtins.input", fim)
    conversa("boleto da Alfa")
    assert memoria.main(["esquecer", "Alfa"]) == 1
    assert pedidos() == ["boleto da Alfa"]


@pytest.mark.parametrize("texto,cita", [
    ("reunião esta semana", False),
    ("a Ana ligou", True),
    ("planilha_ana.xlsx", True),
    ("linha 1\nAna Souza", True),
])
def test_nome_curto_nao_leva_quem_so_se_parece(banco, digita, texto, cita):
    conversa("olha", leu={"texto": texto})
    digita("APAGAR")
    memoria.main(["esquecer", "ana"])
    assert (pedidos() == []) is cita


@pytest.mark.parametrize("busca", ["12.345.678/0001-90", "12345678000190"])
@pytest.mark.parametrize("guardado", ["12.345.678/0001-90", "12345678000190"])
def test_documento_acha_com_ou_sem_pontuacao(banco, digita, busca, guardado):
    conversa(f"confere {guardado}")
    digita("APAGAR")
    memoria.main(["esquecer", busca])
    assert pedidos() == []


@pytest.mark.parametrize("termo", ["", "  ", "ab", "...", "12"])
def test_termo_curto_demais_e_recusado(banco, digita, termo):
    conversa("ab 12 ...")
    digita("APAGAR")
    assert memoria.main(["esquecer", termo]) == 1
    assert len(pedidos()) == 1


def test_o_nome_some_tambem_de_dentro_do_arquivo_do_banco(banco, digita):
    """DELETE comum só marca o espaço como livre: o texto continuaria lá."""
    for i in range(30):
        conversa(f"pedido {i}", "Zebulao " * 100)
    digita("APAGAR")
    memoria.main(["esquecer", "Zebulão"])
    assert b"Zebulao" not in config.BANCO.read_bytes()


def test_receita_estragada_que_cita_o_cliente_tambem_sai(banco, digita):
    pasta = config.MEMORIA / "receitas"
    pasta.mkdir(parents=True)
    (pasta / "ruim.json").write_text('{"pedidos": ["boleto da Alfa"', encoding="utf-8")
    digita("APAGAR")
    memoria.main(["esquecer", "Alfa"])
    assert codigos() == []


def test_nada_encontrado_avisa_e_nao_pergunta(banco, monkeypatch, capsys):
    monkeypatch.setattr("builtins.input", lambda *_: pytest.fail("não devia perguntar"))
    assert memoria.main(["esquecer", "Alfa"]) == 0
    assert "Nada" in capsys.readouterr().out
