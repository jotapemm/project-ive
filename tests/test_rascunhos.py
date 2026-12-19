"""
Rascunhos no Outlook. Nenhum teste encosta no Outlook de verdade: o `_outlook`
é trocado por um falso que anota o que receberia. Planilha e boletos são os
mesmos arquivos gerados do test_envios.py.
"""

import json
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import chamadas, texto
from test_envios import (CLI_A, CLI_B, CLI_C, VENC, boleto_pdf, planilha,  # noqa: F401
                         rotina)

from ive import aprovacao, envios, loop, registry
from ive.tools import rascunhos

PEDIDO = {"rotina": "compensacao", "mes": "2026-12"}


class _Propriedades(dict):
    def Add(self, nome, _tipo):
        self[nome] = SimpleNamespace(Value="")
        return self[nome]

    def Find(self, nome):
        return self.get(nome)


class _Item:
    def __init__(self, caixa):
        self._caixa = caixa
        self.To = self.Subject = self.Body = ""
        self.anexos, self.UserProperties = [], _Propriedades()
        self.Attachments = SimpleNamespace(Add=self._anexar)

    def _anexar(self, caminho):
        if self._caixa.recusar in self.To:
            raise RuntimeError("anexo recusado")
        self.anexos.append(caminho)

    def Save(self):
        self._caixa.rascunhos.append(self)
        if len(self._caixa.rascunhos) == self._caixa.parar_depois_de:
            rascunhos.parar()

    def Send(self):
        pytest.fail("a iVE nunca envia")


@pytest.fixture
def outlook(monkeypatch):
    """Um Outlook de mentira. `.rascunhos` = o que ficou na pasta."""
    caixa = SimpleNamespace(rascunhos=[], abertos=0, parar_depois_de=0, recusar="?")

    @contextmanager
    def falso():
        caixa.abertos += 1
        pasta = SimpleNamespace(Items=caixa.rascunhos)
        yield SimpleNamespace(
            CreateItem=lambda _tipo: _Item(caixa),
            GetNamespace=lambda _n: SimpleNamespace(GetDefaultFolder=lambda n: {16: pasta}[n]))

    monkeypatch.setattr(rascunhos, "_outlook", falso)
    rascunhos.liberar()
    rascunhos._mostrado.clear()
    yield caixa
    rascunhos.liberar()


@pytest.fixture
def mes_pronto(rotina):  # noqa: F811
    """A e B prontos; C com o valor diferente. E o texto do e-mail configurado."""
    from ive import config

    plan, pasta = rotina
    cfg = Path(config.ENVIOS)
    dados = json.loads(cfg.read_text(encoding="utf-8"))
    dados["rotinas"]["compensacao"]["email"] = {
        "assunto": "Boleto - {competencia}",
        "corpo": "Olá, {cliente}! R$ {valor}, vence {vencimento}."}
    cfg.write_text(json.dumps(dados), encoding="utf-8")
    linhas = [["Cliente A", CLI_A, "LP", 1240.0, VENC, "a@x.com; fin@x.com"],
              ["Cliente B", CLI_B, "LP", 500.0, VENC, "b@x.com"],
              ["Cliente C", CLI_C, "LP", 300.0, VENC, "c@x.com"]]
    planilha(plan, linhas)
    for nome, doc, centavos in (("A", CLI_A, 124000), ("B", CLI_B, 50000), ("C", CLI_C, 99900)):
        boleto_pdf(pasta, nome, f"BOL HC122026 - {nome} - DEZEMBRO.pdf", doc, centavos)
    return SimpleNamespace(planilha=plan, linhas=linhas, config=cfg)


# --- o que sai -------------------------------------------------------------

def test_um_rascunho_por_cliente_pronto_com_o_boleto_dele(outlook, mes_pronto):
    r = rascunhos.criar_rascunhos(**PEDIDO)
    a, b = outlook.rascunhos
    assert (a.To, a.Subject) == ("a@x.com; fin@x.com", "Boleto - 12/2026")
    assert a.Body == "Olá, Cliente A! R$ 1.240,00, vence 20/12/2026."
    assert [Path(x).name for x in a.anexos] == ["BOL HC122026 - A - DEZEMBRO.pdf"]
    assert Path(b.anexos[0]).is_file() and "- B -" in b.anexos[0]
    assert r["criados"] == 2 and r["clientes"] == ["Cliente A", "Cliente B"]
    assert "Nada foi enviado" in r["aviso"]


def test_quem_tem_pendencia_fica_de_fora(outlook, mes_pronto):
    rascunhos.criar_rascunhos(**PEDIDO)
    assert not [i for i in outlook.rascunhos if "c@x.com" in i.To]


def test_nao_existe_envio_neste_codigo():
    fonte = Path(rascunhos.__file__).read_text(encoding="utf-8")
    assert ".Send(" not in fonte


def test_pedir_de_novo_nao_duplica(outlook, mes_pronto):
    rascunhos.criar_rascunhos(**PEDIDO)
    r = rascunhos.criar_rascunhos(**PEDIDO)
    assert len(outlook.rascunhos) == 2
    assert r["criados"] == 0 and r["ja_tinham_rascunho"] == 2


def test_item_estranho_na_pasta_nao_atrapalha(outlook, mes_pronto):
    outlook.rascunhos.append(SimpleNamespace())  # um convite não tem UserProperties
    assert rascunhos.criar_rascunhos(**PEDIDO)["criados"] == 2


def test_parar_interrompe_entre_um_e_outro(outlook, mes_pronto):
    outlook.parar_depois_de = 1
    r = rascunhos.criar_rascunhos(**PEDIDO)
    assert r["parado_pelo_usuario"] is True and r["criados"] == 1


def test_falha_de_um_nao_esconde_os_outros(outlook, mes_pronto):
    outlook.recusar = "a@x.com"
    r = rascunhos.criar_rascunhos(**PEDIDO)
    assert r["clientes"] == ["Cliente B"]
    assert r["falhas"] == [{"cliente": "Cliente A", "erro": "anexo recusado"}]


def test_ninguem_pronto_nem_abre_o_outlook(outlook, mes_pronto):
    planilha(mes_pronto.planilha, mes_pronto.linhas[2:])
    assert rascunhos.criar_rascunhos(**PEDIDO)["criados"] == 0
    assert outlook.abertos == 0


# --- o texto da empresa -------------------------------------------------------

def test_sem_o_texto_configurado_diz_onde_preencher(outlook, mes_pronto):
    dados = json.loads(mes_pronto.config.read_text(encoding="utf-8"))
    del dados["rotinas"]["compensacao"]["email"]
    mes_pronto.config.write_text(json.dumps(dados), encoding="utf-8")
    with pytest.raises(ValueError, match="envios.exemplo.json"):
        rascunhos.criar_rascunhos(**PEDIDO)
    assert outlook.abertos == 0


def test_campo_que_nao_existe_diz_quais_existem(mes_pronto):
    dados = json.loads(mes_pronto.config.read_text(encoding="utf-8"))
    dados["rotinas"]["compensacao"]["email"]["corpo"] = "Olá, {nome}"
    mes_pronto.config.write_text(json.dumps(dados), encoding="utf-8")
    with pytest.raises(ValueError, match=r"\{cliente\}"):
        rascunhos.criar_rascunhos(**PEDIDO)


def test_o_exemplo_do_repositorio_serve():
    from ive import config

    exemplo = json.loads((config.RAIZ / "empresa" / "envios.exemplo.json").read_text(encoding="utf-8"))
    email = exemplo["rotinas"]["compensacao"]["email"]
    campos = {"cliente": "x", "competencia": "12/2026", "valor": "1", "vencimento": "2"}
    assert "12/2026" in email["assunto"].format(**campos)
    assert "{" not in email["corpo"].format(**campos)


# --- a aprovação --------------------------------------------------------------

def test_o_cartao_mostra_cada_destinatario_e_o_texto(mes_pronto):
    linhas = aprovacao.Pedido("criar_rascunhos", PEDIDO).resumo().splitlines()
    assert linhas[0] == ("Criar 2 rascunho(s) no Outlook: compensacao, 12/2026. "
                         "Nada é enviado.")
    assert linhas[1] == "1. Cliente A: a@x.com; fin@x.com (R$ 1.240,00, vence 20/12/2026)"
    assert "b@x.com" in linhas[2] and "Olá, Cliente A!" in linhas[-1]


def test_e_acao_de_mundo_e_sem_o_sim_nada_acontece(roteiro, outlook, mes_pronto):
    assert registry.efeito("criar_rascunhos") == "mundo"
    roteiro(chamadas(("criar_rascunhos", PEDIDO)), texto("não deixaram"))
    loop.Tarefa().turno("cria os rascunhos")  # portão padrão: negar tudo
    assert outlook.abertos == 0


def test_aprovado_cria_o_que_foi_lido(roteiro, outlook, mes_pronto):
    lidos = []

    def sim(pedido):
        lidos.append(pedido.resumo())
        return aprovacao.Decisao(True)
    roteiro(chamadas(("criar_rascunhos", PEDIDO)), texto("feito"))
    loop.Tarefa(portao=sim).turno("cria os rascunhos")
    assert len(outlook.rascunhos) == 2
    assert all(i.To in lidos[0] for i in outlook.rascunhos)


def test_planilha_mudou_depois_do_cartao_nao_cria_nada(outlook, mes_pronto):
    aprovacao.Pedido("criar_rascunhos", PEDIDO).resumo()
    mes_pronto.linhas[1][5] = "outro@y.com"
    planilha(mes_pronto.planilha, mes_pronto.linhas)
    with pytest.raises(rascunhos.ErroRascunhos, match="mudaram"):
        rascunhos.criar_rascunhos(**PEDIDO)
    assert outlook.abertos == 0


def test_lista_que_nao_chegou_a_aparecer_nao_vale(outlook, mes_pronto, monkeypatch):
    # O cartão falhou ao montar e saiu genérico. Um "sim" ali não leu ninguém.
    de_verdade = envios.prontos
    monkeypatch.setattr(envios, "prontos", lambda *_: 1 / 0)
    assert aprovacao.Pedido("criar_rascunhos", PEDIDO).resumo().startswith("criar_rascunhos(")
    monkeypatch.setattr(envios, "prontos", de_verdade)
    with pytest.raises(rascunhos.ErroRascunhos):
        rascunhos.criar_rascunhos(**PEDIDO)
    assert outlook.abertos == 0


def test_o_modelo_nao_tem_onde_escrever_um_endereco():
    campos = registry._meta("criar_rascunhos")["input_schema"]["properties"]
    assert set(campos) == {"rotina", "mes"}
