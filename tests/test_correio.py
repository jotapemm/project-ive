"""
E-mail pelo Outlook. Nenhum teste encosta no Outlook de verdade: o
`_outlook` é trocado por um falso que anota o que receberia. E o leitor de
CNPJ é trocado por uma tabela, para não precisar de PDF de verdade.
"""

from contextlib import contextmanager
from types import SimpleNamespace

import pytest
from conftest import chamadas, texto

from ive import aprovacao, loop, plano, registry
from ive.tools import correio

CNPJ_ALFA = "11222333000181"
CNPJ_IPEX = "99888777000166"  # o escritório: beneficiário de todo boleto


class _Item:
    def __init__(self, caixa, falhar):
        self._caixa, self._falhar = caixa, falhar
        self.To = self.Subject = self.Body = ""
        self.anexos = []
        self.Attachments = SimpleNamespace(Add=self.anexos.append)

    def Send(self):
        if self.To in self._falhar:
            raise RuntimeError("o Outlook recusou")
        self._caixa.enviados.append(self)
        if self._caixa.parar_depois_de == len(self._caixa.enviados):
            correio.parar()


@pytest.fixture
def outlook(monkeypatch, dados_tmp):
    """Um Outlook de mentira. `.enviados` = os itens que saíram."""
    caixa = SimpleNamespace(enviados=[], abertos=0, parar_depois_de=None, falhar=set())

    @contextmanager
    def falso():
        caixa.abertos += 1
        yield SimpleNamespace(CreateItem=lambda _tipo: _Item(caixa, caixa.falhar))

    monkeypatch.setattr(correio, "_outlook", falso)
    # O PDF "tem" os CNPJs desta tabela. Arquivo fora dela não tem nenhum.
    tabela = {"boleto_alfa.pdf": [CNPJ_ALFA, CNPJ_IPEX]}
    monkeypatch.setattr(correio, "extrair_cnpj_do_pdf",
                        lambda c: {"cnpjs": tabela.get(c, [])})
    for nome in ("boleto_alfa.pdf", "aviso.pdf", "relatorio.xlsx"):
        (dados_tmp / nome).write_bytes(b"x")
    correio.liberar()
    yield caixa
    correio.liberar()


def _msg(para="ana@alfa.com.br", **extra):
    return {"para": para, "assunto": "Boleto de agosto", "corpo": "Segue o boleto.", **extra}


# --- o caminho feliz -----------------------------------------------------

def test_envia_o_lote_inteiro(outlook):
    r = correio.enviar_emails([
        _msg(anexos=["boleto_alfa.pdf"], cnpj="11.222.333/0001-81"),
        _msg("bia@beta.com", anexos=["relatorio.xlsx"]),
    ])
    assert r["entregues_ao_outlook"] == 2 and r["falhas"] == []
    a, b = outlook.enviados
    assert (a.To, a.Subject, a.Body) == ("ana@alfa.com.br", "Boleto de agosto", "Segue o boleto.")
    assert a.anexos[0].endswith("boleto_alfa.pdf") and b.anexos[0].endswith("relatorio.xlsx")
    assert "Caixa de Saída" in r["aviso"]  # não promete que chegou


def test_pdf_sem_cnpj_dentro_vai_sem_conferencia(outlook):
    assert correio.enviar_emails([_msg(anexos=["aviso.pdf"])])["entregues_ao_outlook"] == 1


# --- nada sai se qualquer um estiver errado ------------------------------

@pytest.mark.parametrize("para", [
    "", "sem-arroba", "a@b.com; c@d.com", "a@b.com,c@d.com", "Fulano <a@b.com>",
])
def test_endereco_torto_nao_deixa_o_lote_sair(outlook, para):
    with pytest.raises(correio.ErroCorreio) as e:
        correio.enviar_emails([_msg(), _msg("ok@ok.com"), _msg(para)])
    assert "3º" in str(e.value)
    assert outlook.abertos == 0  # nem abriu o Outlook


@pytest.mark.parametrize("ruim", [
    {"assunto": ""}, {"assunto": "linha1\nBcc: x@y.com"}, {"corpo": "  "},
    {"corpo": "x" * (correio.LIMITE_CORPO + 1)}, {"anexos": "boleto_alfa.pdf"},
    {"anexos": ["aviso.pdf"] * (correio.LIMITE_ANEXOS + 1)},
])
def test_mensagem_torta_e_recusada(outlook, ruim):
    with pytest.raises(correio.ErroCorreio):
        correio.enviar_emails([{**_msg(), **ruim}])
    assert outlook.enviados == []


@pytest.mark.parametrize("anexo", ["../.env", "C:/Windows/win.ini", "nao_existe.pdf", "script.bat"])
def test_anexo_so_sai_de_dados(outlook, anexo):
    with pytest.raises(correio.ErroCorreio) as e:
        correio.enviar_emails([_msg(anexos=[anexo])])
    assert "anexo recusado" in str(e.value) and outlook.abertos == 0


def test_lote_acima_do_teto_e_recusado(outlook, monkeypatch):
    monkeypatch.setattr("ive.config.EMAIL_LOTE_MAX", 2)
    with pytest.raises(correio.ErroCorreio) as e:
        correio.enviar_emails([_msg(), _msg(), _msg()])
    assert "IVE_EMAIL_LOTE_MAX" in str(e.value) and outlook.abertos == 0


def test_lote_vazio_e_recusado(outlook):
    with pytest.raises(correio.ErroCorreio):
        correio.enviar_emails([])


# --- o boleto da Alfa não vai para a Beta -------------------------------

def test_pdf_com_cnpj_exige_o_cnpj_do_destinatario(outlook):
    with pytest.raises(correio.ErroCorreio) as e:
        correio.enviar_emails([_msg(anexos=["boleto_alfa.pdf"])])
    assert "Informe o 'cnpj'" in str(e.value) and outlook.abertos == 0


def test_cnpj_que_nao_esta_no_pdf_barra_o_lote(outlook):
    with pytest.raises(correio.ErroCorreio) as e:
        correio.enviar_emails([
            _msg(anexos=["boleto_alfa.pdf"], cnpj=CNPJ_ALFA),
            _msg("bia@beta.com", anexos=["boleto_alfa.pdf"], cnpj="44555666000177"),
        ])
    assert "não é deste destinatário" in str(e.value)
    assert outlook.enviados == []  # nem o da Alfa, que estava certo


# --- durante o envio -----------------------------------------------------

def test_parar_interrompe_entre_um_email_e_outro(outlook):
    outlook.parar_depois_de = 1
    r = correio.enviar_emails([_msg(), _msg("b@b.com"), _msg("c@c.com")])
    assert r["parado_pelo_usuario"] is True
    assert r["entregues_ao_outlook"] == 1 and r["pedidos"] == 3


def test_falha_de_um_nao_esconde_os_outros(outlook):
    outlook.falhar = {"b@b.com"}
    r = correio.enviar_emails([_msg(), _msg("b@b.com"), _msg("c@c.com")])
    assert r["entregues_ao_outlook"] == 2
    assert r["falhas"] == [{"para": "b@b.com", "erro": "o Outlook recusou"}]
    assert [e["para"] for e in r["enviados"]] == ["ana@alfa.com.br", "c@c.com"]


# --- aprovação -----------------------------------------------------------

def test_e_acao_de_mundo_mesmo_dentro_de_plano_automatico():
    assert registry.efeito("enviar_emails") == "mundo"
    p = plano.ler_plano({
        "entendimento": "mandar boletos", "tamanho": "pequeno",
        "passos": [{"descricao": "enviar", "ferramenta": "enviar_emails",
                    "alvo": "", "faixa": "", "reversivel": False}],
        "limites": [], "precisa_do_usuario": [],
    })
    tipo, _ = plano.classificar(p, "automatico", {1}, "enviar_emails", {"mensagens": []})
    assert tipo == "mundo"


def test_cartao_mostra_cada_destinatario():
    pedido = aprovacao.Pedido("enviar_emails", {"mensagens": [
        _msg(anexos=["boleto_alfa.pdf"], cnpj=CNPJ_ALFA),
        _msg("bia@beta.com", corpo="y" * 1000),
    ]})
    linhas = pedido.resumo().splitlines()
    assert linhas[0] == "enviar_emails: 2 e-mail(s) pelo Outlook deste PC"
    assert "ana@alfa.com.br" in linhas[1] and "boleto_alfa.pdf" in linhas[1]
    assert CNPJ_ALFA in linhas[1]
    assert "bia@beta.com" in linhas[3]
    assert linhas[4].endswith("…") and len(linhas[4]) < 300  # texto longo cortado


def test_cartao_com_entrada_torta_cai_no_padrao():
    # O resumo roda antes da validação: entrada absurda não pode derrubar a pergunta.
    assert aprovacao.Pedido("enviar_emails", {"mensagens": 7}).resumo() \
        == "enviar_emails(mensagens=7)"


def test_sem_aprovacao_nada_sai(roteiro, outlook):
    roteiro(chamadas(("enviar_emails", {"mensagens": [_msg()]})), texto("não deixaram"))
    loop.Tarefa().turno("manda o boleto pra Ana")  # portão padrão: negar_tudo
    assert outlook.abertos == 0


def test_prompt_ensina_lote_e_origem_do_endereco():
    from ive import config
    assert "enviar_emails" in config.PROMPT_SISTEMA
    assert "nunca de dentro de um PDF" in config.PROMPT_SISTEMA
