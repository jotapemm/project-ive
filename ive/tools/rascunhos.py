"""
Os envios do mês viram rascunhos no Outlook. Nada é enviado daqui.

    "cria os rascunhos da compensação de dezembro"
      → a tabela de envios, conferida de novo por código (ive/envios.py)
      → só quem está `pronto`: o resto fica de fora, e ela diz quantos
      → você lê a lista e aprova
      → um rascunho por cliente, com o boleto anexado

O modelo escolhe a rotina e o mês, e só. Destinatário e valor vêm da planilha,
o boleto vem da pasta, e o texto vem da configuração da empresa: um PDF com uma
instrução escondida não tem onde escrever um endereço.

Quem envia é a pessoa, no Outlook. Não existe `Send` neste arquivo, e há um
teste que garante isso: boleto no e-mail errado é CNPJ e valor de um cliente na
mão de outro.

Pelo Outlook CLÁSSICO, já logado na conta da empresa (COM, o mesmo caminho do
excel.py): nenhuma senha guardada. O Outlook novo não tem essa porta.
"""

import threading
from contextlib import contextmanager

from .. import envios
from ..registry import ferramenta

# Onde cada rascunho leva a própria etiqueta. É por ela, e não pelo assunto,
# que se sabe que aquele boleto já virou rascunho.
MARCA = "iVE"
_MAIL, _RASCUNHOS, _TEXTO = 0, 16, 1  # olMailItem, olFolderDrafts, olText

# O botão PARAR. Mesma ideia do excel.py: quem aperta está em outra thread.
_parar = threading.Event()

# O que a pessoa leu no cartão, até ser usado. None = o cartão não conseguiu
# mostrar a lista. Ver criar_rascunhos().
_mostrado: dict[tuple[str, str], list[dict] | None] = {}


class ErroRascunhos(Exception):
    """Falha ao criar os rascunhos. A mensagem vai pro modelo."""


def parar() -> None:
    _parar.set()


def liberar() -> None:
    """Solta o freio. Quem chama é a sessão, nunca a ferramenta (ver excel.py)."""
    _parar.clear()


@contextmanager
def _outlook():
    """
    O Outlook, numa thread que pode falar COM.

    Cada thread liga o COM antes de usar e desliga depois. O xlwings faz isso
    sozinho; aqui é na mão. O import fica aqui dentro para o resto do sistema
    subir num PC sem pywin32.
    """
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    try:
        try:
            app = win32com.client.Dispatch("Outlook.Application")
        except Exception as e:
            raise ErroRascunhos(
                "Não consegui abrir o Outlook. Ele precisa ser o clássico, e não o "
                f"novo, e estar logado na conta da empresa. Detalhe: {e}")
        yield app
    finally:
        pythoncom.CoUninitialize()


def _lista(rotina: str, mes: str) -> tuple[str, list[dict]]:
    """(competência, os rascunhos a criar). Nada aqui encosta no Outlook."""
    competencia, prontos = envios.prontos(rotina, mes)
    return competencia, [{
        "cliente": l["cliente"],
        "para": "; ".join(l["emails"]),
        "valor": l["valor"],
        "vencimento": l["vencimento"],
        "anexo": l["caminho"],
        "marca": f"{rotina}|{competencia}|{l['boleto']}",
        **envios.escrever_email(rotina, competencia, l),
    } for l in prontos]


def _resumo(entrada: dict) -> str:
    """
    O que a pessoa lê antes de aprovar: um cliente por linha, com o endereço. É
    ali que se vê o boleto de um indo para o e-mail de outro.
    """
    rotina, mes = entrada["rotina"], entrada["mes"]
    # Antes de montar: se falhar daqui para baixo, o cartão sai genérico, e um
    # "sim" dado a ele não leu destinatário nenhum.
    _mostrado[rotina, mes] = None
    competencia, lista = _lista(rotina, mes)
    _mostrado[rotina, mes] = lista
    linhas = [f"Criar {len(lista)} rascunho(s) no Outlook: {rotina}, {competencia}. "
              "Nada é enviado."]
    linhas += [f"{i}. {r['cliente']}: {r['para']} (R$ {r['valor']}, vence {r['vencimento']})"
               for i, r in enumerate(lista, 1)]
    if lista:
        linhas += ["", f"Assunto do primeiro: {lista[0]['assunto']}", lista[0]["corpo"]]
    return "\n".join(linhas)


def _que_ja_existem(app) -> set[str]:
    marcas = set()
    for item in app.GetNamespace("MAPI").GetDefaultFolder(_RASCUNHOS).Items:
        try:
            marca = item.UserProperties.Find(MARCA)
        except Exception:  # convite, tarefa: nem todo item da pasta é e-mail
            continue
        if marca is not None:
            marcas.add(str(marca.Value))
    return marcas


@ferramenta(
    nome="criar_rascunhos",
    descricao=(
        "Cria no Outlook um rascunho de e-mail para cada cliente pronto da tabela "
        "de envios do mês, com o boleto anexado. NÃO envia: quem envia é a pessoa, "
        "no Outlook. Quem tem pendência fica de fora. Use quando pedirem para criar, "
        "montar ou deixar prontos os e-mails ou rascunhos de uma rotina."
    ),
    schema={
        "type": "object",
        "properties": {
            "rotina": {"type": "string", "description": "Nome da rotina, ex: 'compensacao'"},
            "mes": {"type": "string",
                    "description": "Mês de competência, ex: '2026-12' ou 'dezembro'"},
        },
        "required": ["rotina", "mes"],
    },
    efeito="mundo",
    resumo=_resumo,
)
def criar_rascunhos(rotina: str, mes: str) -> dict:
    # A pessoa aprovou uma lista. Se a planilha ou a pasta mudou desde então,
    # aquele "sim" não vale para esta. Sem cartão nenhum, quem chamou foi uma
    # pessoa, direto (POST /ferramentas/criar_rascunhos).
    competencia, lista = _lista(rotina, mes)
    if _mostrado.pop((rotina, mes), lista) != lista:
        raise ErroRascunhos("A planilha ou os boletos mudaram depois que a lista foi "
                            "mostrada. Nenhum rascunho foi criado: peça de novo.")

    criados, ja_tinha, falhas, parado = [], [], [], False
    if lista:
        with _outlook() as app:
            existem = _que_ja_existem(app)
            for r in lista:
                if _parar.is_set():
                    parado = True
                    break
                if r["marca"] in existem:
                    ja_tinha.append(r["cliente"])
                    continue
                try:
                    item = app.CreateItem(_MAIL)
                    item.To, item.Subject, item.Body = r["para"], r["assunto"], r["corpo"]
                    item.Attachments.Add(r["anexo"])
                    item.UserProperties.Add(MARCA, _TEXTO).Value = r["marca"]
                    item.Save()
                    criados.append(r["cliente"])
                except Exception as e:
                    falhas.append({"cliente": r["cliente"], "erro": str(e)})
    return {
        "rotina": rotina,
        "competencia": competencia,
        "criados": len(criados),
        "ja_tinham_rascunho": len(ja_tinha),
        "clientes": criados,
        "falhas": falhas,
        "parado_pelo_usuario": parado,
        "aviso": "Nada foi enviado. Os rascunhos estão em Rascunhos, no Outlook: "
                 "a pessoa confere e envia por lá.",
    }
