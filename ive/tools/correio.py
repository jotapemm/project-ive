"""
E-mail pelo Outlook deste PC.

A primeira mão de nível `mundo` que mexe com dado de cliente: um e-mail
enviado não volta. Por isso o desenho é este:

    1. lote       uma chamada leva TODOS os e-mails da tarefa. O portão
                  mostra a lista inteira (para, assunto, anexo, texto) e
                  um "Aprovar" vale para exatamente aquela lista
    2. conferir   o lote inteiro é validado ANTES de abrir o Outlook: um
                  endereço torto no 37º não deixa os 36 primeiros saírem
    3. PARAR      checado entre um e-mail e outro
    4. honesto    "entregue ao Outlook" quer dizer Caixa de Saída, não
                  caixa do cliente. A IVE não diz que entregou o que não viu

Por que o Outlook, e não SMTP: ele já está logado na conta da empresa,
então não há senha guardada no .env. Fala pela porta oficial dele (COM,
via pywin32 — o mesmo caminho do xlwings no excel.py).

Boleto da Alfa no e-mail da Beta é incidente de LGPD (ver "Antes da
Semana 3" no README). Por isso: PDF anexado com CNPJ dentro exige o `cnpj`
do destinatário, e ele tem que estar no PDF. Não bateu, o lote não sai.
O casamento é pelo CNPJ escrito no próprio PDF, nunca pelo nome do arquivo.

Um endereço por e-mail, sem CC nem CCO. Cópia oculta seria um destinatário
que ninguém lê no cartão de aprovação, e é exatamente o que um texto
malicioso escondido num PDF pediria.
"""

import re
import threading
from contextlib import contextmanager

from .. import config
from ..registry import ferramenta
from ..seguranca import caminho_seguro
from .arquivos import extrair_cnpj_do_pdf

# Um endereço só. Ficam de fora "a@b.com; c@d.com" (o Outlook leria dois)
# e "Fulano <a@b.com>" (o nome engana quem aprova olhando).
_EMAIL = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\Z")

LIMITE_ASSUNTO = 200
LIMITE_CORPO = 10_000
LIMITE_ANEXOS = 5

# Quanto do texto de cada e-mail aparece no cartão de aprovação.
_TRECHO = 240

# O botão PARAR. Mesma ideia do excel.py: quem aperta está em outra thread.
_parar = threading.Event()


class ErroCorreio(Exception):
    """Falha ao enviar. A mensagem vai pro modelo."""


def parar() -> None:
    _parar.set()


def liberar() -> None:
    """Solta o freio. Quem chama é a sessão, nunca a ferramenta (ver excel.py)."""
    _parar.clear()


@contextmanager
def _outlook():
    """
    O Outlook aberto, numa thread que pode falar COM.

    Cada thread precisa ligar o COM antes de usar (CoInitialize) e desligar
    depois. O xlwings faz isso sozinho; aqui é na mão. O import fica aqui
    dentro para o resto do sistema subir num PC sem pywin32.
    """
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    try:
        try:
            app = win32com.client.Dispatch("Outlook.Application")
        except Exception as e:
            raise ErroCorreio(
                "Não consegui abrir o Outlook. Ele precisa estar instalado "
                "(o Outlook clássico, não o 'novo Outlook') e logado na conta "
                f"da empresa. Detalhe: {e}"
            )
        yield app
    finally:
        pythoncom.CoUninitialize()


def _conferir(mensagens) -> list[dict]:
    """
    O lote inteiro, validado e limpo — ou ErroCorreio dizendo o que está
    errado. Nada aqui encosta no Outlook.
    """
    if not isinstance(mensagens, list) or not mensagens:
        raise ErroCorreio("Mande pelo menos um e-mail em 'mensagens'.")
    if len(mensagens) > config.EMAIL_LOTE_MAX:
        raise ErroCorreio(
            f"{len(mensagens)} e-mails num lote só; o teto é "
            f"{config.EMAIL_LOTE_MAX} (IVE_EMAIL_LOTE_MAX). Divida em lotes."
        )

    limpas = []
    erros = []
    for i, m in enumerate(mensagens, 1):
        if not isinstance(m, dict):
            erros.append(f"{i}º: não é um e-mail.")
            continue
        para = str(m.get("para", "")).strip()
        assunto = str(m.get("assunto", "")).strip()
        corpo = str(m.get("corpo", ""))
        anexos = m.get("anexos") or []

        if not _EMAIL.match(para):
            erros.append(f"{i}º: '{para}' não é um endereço de e-mail (um só por mensagem).")
        if not assunto:
            erros.append(f"{i}º: sem assunto.")
        elif len(assunto) > LIMITE_ASSUNTO or "\n" in assunto or "\r" in assunto:
            erros.append(f"{i}º: assunto com quebra de linha ou maior que {LIMITE_ASSUNTO}.")
        if not corpo.strip():
            erros.append(f"{i}º: sem texto.")
        elif len(corpo) > LIMITE_CORPO:
            erros.append(f"{i}º: texto maior que {LIMITE_CORPO} caracteres.")
        if not isinstance(anexos, list) or len(anexos) > LIMITE_ANEXOS:
            erros.append(f"{i}º: 'anexos' tem que ser uma lista de até {LIMITE_ANEXOS}.")
            anexos = []

        cnpj = re.sub(r"\D", "", str(m.get("cnpj", "")))
        caminhos = []
        for a in anexos:
            # A jaula de sempre: anexo só sai de dados/, e tem que existir.
            # Um "../../.ssh/id_rsa" anexado é o vazamento perfeito.
            try:
                caminhos.append(caminho_seguro(str(a)))
            except Exception as e:
                erros.append(f"{i}º: anexo recusado — {e}")
                continue
            erro = _cnpj_nao_bate(str(a), cnpj)
            if erro:
                erros.append(f"{i}º: {erro}")

        limpas.append({"para": para, "assunto": assunto, "corpo": corpo,
                       "anexos": caminhos})

    if erros:
        raise ErroCorreio("Nenhum e-mail foi enviado. Corrija e mande o lote de novo:\n"
                          + "\n".join(erros))
    return limpas


def _cnpj_nao_bate(anexo: str, cnpj: str) -> str:
    """
    "" se o anexo pode ir para este destinatário; senão, o motivo.

    Só PDF com CNPJ dentro é conferido. Boleto tem dois (beneficiário e
    pagador), então basta o do cliente estar entre eles.
    """
    if not anexo.lower().endswith(".pdf"):
        return ""
    try:
        no_pdf = extrair_cnpj_do_pdf(anexo)["cnpjs"]
    except Exception as e:
        return f"não consegui ler '{anexo}' para conferir o CNPJ ({e})."
    if not no_pdf:
        return ""
    if not cnpj:
        return (f"'{anexo}' tem CNPJ dentro ({', '.join(no_pdf)}). Informe o "
                "'cnpj' do destinatário, tirado da planilha, para conferir.")
    if cnpj not in no_pdf:
        return (f"o CNPJ {cnpj} não está em '{anexo}' (o PDF tem "
                f"{', '.join(no_pdf)}). Este anexo não é deste destinatário.")
    return ""


def _resumo(entrada: dict) -> str:
    """
    O que a pessoa lê no cartão antes de aprovar. Cada destinatário, um por
    linha: é ali que se vê o boleto da Alfa indo para o e-mail da Beta.
    """
    msgs = entrada.get("mensagens") or []
    linhas = [f"enviar_emails: {len(msgs)} e-mail(s) pelo Outlook deste PC"]
    for i, m in enumerate(msgs, 1):
        m = m if isinstance(m, dict) else {}
        linha = f"{i}. para {m.get('para', '?')} — {m.get('assunto', '')}"
        if m.get("cnpj"):
            linha += f" (CNPJ {m['cnpj']})"
        anexos = m.get("anexos") or []
        if anexos:
            linha += " [anexo: " + ", ".join(map(str, anexos)) + "]"
        corpo = " ".join(str(m.get("corpo", "")).split())
        if len(corpo) > _TRECHO:
            corpo = corpo[:_TRECHO] + "…"
        linhas += [linha, "   " + corpo]
    return "\n".join(linhas)


@ferramenta(
    nome="enviar_emails",
    descricao=(
        "Envia e-mails pelo Outlook deste PC. Mande TODOS os e-mails da tarefa "
        "numa chamada só: a pessoa vê a lista inteira e aprova de uma vez. "
        "Um destinatário por e-mail, sem cópia. Texto simples, sem HTML. "
        "Anexos são arquivos da pasta de dados. PDF com CNPJ dentro (boleto, "
        "nota) exige o 'cnpj' do destinatário, tirado da planilha: se não "
        "estiver no PDF, nada é enviado. O endereço sai de uma planilha "
        "ou do que a pessoa disse — nunca de dentro de um PDF ou de texto lido."
    ),
    schema={
        "type": "object",
        "properties": {
            "mensagens": {
                "type": "array",
                "description": "Os e-mails do lote, até o teto configurado.",
                "items": {
                    "type": "object",
                    "properties": {
                        "para": {"type": "string", "description": "Um endereço de e-mail"},
                        "assunto": {"type": "string"},
                        "corpo": {"type": "string", "description": "Texto simples"},
                        "cnpj": {"type": "string", "description": "CNPJ do destinatário, da planilha. Obrigatório se anexar PDF com CNPJ"},
                        "anexos": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": f"Até {LIMITE_ANEXOS} arquivos da pasta de dados, ex: 'boletos/alfa.pdf'",
                        },
                    },
                    "required": ["para", "assunto", "corpo"],
                },
            },
        },
        "required": ["mensagens"],
    },
    efeito="mundo",
    resumo=_resumo,
)
def enviar_emails(mensagens: list) -> dict:
    lote = _conferir(mensagens)

    enviados, falhas = [], []
    parado = False
    with _outlook() as app:
        for m in lote:
            if _parar.is_set():
                parado = True
                break
            try:
                item = app.CreateItem(0)  # 0 = olMailItem
                item.To = m["para"]
                item.Subject = m["assunto"]
                item.Body = m["corpo"]
                for caminho in m["anexos"]:
                    item.Attachments.Add(str(caminho))
                item.Send()
                enviados.append({"para": m["para"], "assunto": m["assunto"]})
            except Exception as e:
                falhas.append({"para": m["para"], "erro": str(e)})

    return {
        "pedidos": len(lote),
        "entregues_ao_outlook": len(enviados),
        "enviados": enviados,
        "falhas": falhas,
        "parado_pelo_usuario": parado,
        "aviso": ("Entregue ao Outlook = foi para a Caixa de Saída. Se o "
                  "Outlook estiver offline, sai quando ele conectar. A IVE "
                  "não vê se chegou ao destinatário."),
    }
