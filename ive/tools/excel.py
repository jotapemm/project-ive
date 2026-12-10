"""
Excel ao vivo: o Python controla o Excel ABERTO, e a pessoa vê as
células mudando na frente dela.

Diferente de planilha.py, que lê o arquivo por trás com pandas. Aqui a
conversa é com o próprio Excel, pela porta oficial dele (COM, via
xlwings) — o código não adivinha onde clicar.

Três camadas protegem a planilha de verdade, e nenhuma confia nas outras:

    1. cópia      o IVE nunca abre a original; trabalha em
                  "<nome> (rascunho IVE).xlsx", ao lado dela
    2. rascunho   AutoSalvamento desligado, e o IVE nunca salva:
                  tudo fica só na memória do Excel
    3. você       quem salva é um humano, depois de revisar na tela

Ctrl+Z NÃO é camada: mudança feita por automação não entra no histórico
de desfazer do Excel. Medimos.

Threads: o xlwings liga o COM sozinho em cada thread (medido), mas objeto
COM não atravessa thread. Por isso nada aqui guarda o livro entre uma
chamada e outra: cada chamada reabre pelo caminho, e o Excel que já está
aberto é reaproveitado (a segunda abertura leva ~1 s, não 6).
"""

import re
import shutil
import threading
import time

import xlwings as xw

from .. import config
from ..registry import Alvo, ferramenta
from ..seguranca import MARCA_RASCUNHO, caminho_seguro, chave_de_arquivo

# No modo acompanhar, 100 células já é 1 minuto assistindo. E o portão
# mostra o lote inteiro pra alguém aprovar: mil células ninguém lê.
LIMITE_CELULAS = 100

# Uma célula só: letras da coluna + número da linha. Fica de fora "A:A"
# (a coluna inteira, 1 milhão de linhas), "A1:XFD1048576" e "Plan2!A1".
_CELULA = re.compile(r"^[A-Z]{1,3}[1-9][0-9]{0,6}\Z")

# O botão PARAR. Event e não bool porque quem aperta o botão está em
# outra thread do servidor (ver ive/sessao.py).
_parar = threading.Event()


class ErroExcel(Exception):
    """Falha ao trabalhar no Excel. A mensagem vai pro modelo."""


def parar() -> None:
    _parar.set()


def liberar() -> None:
    """
    Solta o freio. Quem chama é a sessão, quando a pessoa manda a próxima
    mensagem — nunca a própria ferramenta: um PARAR apertado enquanto o
    Excel ainda abria seria apagado por ela, e o lote sairia inteiro.
    """
    _parar.clear()


def _literal(valor):
    """
    Texto entra como texto, número entra como número: o Excel não adivinha.

    Sem isto ele interpreta o que recebe. Medido aqui:
        "=1+1"  vira fórmula e é CALCULADA  (a porta da injeção)
        "1/2"   vira 2 de janeiro
    O apóstrofo na frente é o jeito do próprio Excel dizer "isto é
    texto": não aparece na célula e não volta na leitura.
    """
    if isinstance(valor, str):
        return "'" + valor
    return valor


def _abrir_rascunho(caminho: str):
    original = caminho_seguro(caminho)
    if original.suffix.lower() != ".xlsx":
        raise ErroExcel("Só trabalho ao vivo em .xlsx.")

    if original.stem.endswith(MARCA_RASCUNHO):
        rascunho = original  # pediram o próprio rascunho: continua nele
    else:
        rascunho = original.with_name(original.stem + MARCA_RASCUNHO + original.suffix)
    if not rascunho.exists():
        shutil.copy(original, rascunho)

    livro = xw.Book(str(rascunho))  # se já estiver aberto, reaproveita

    # Pergunta antes de mexer: fora do OneDrive o AutoSalvamento nunca
    # liga, e tentar desligá-lo ali dá erro (medido).
    try:
        ligado = livro.api.AutoSaveOn
    except AttributeError:
        ligado = False  # Excel antigo: a propriedade nem existe
    if ligado:
        # Se ESTA linha falhar, a tarefa cai inteira, de propósito: na
        # dúvida se o rascunho existe, não se escreve nada.
        livro.api.AutoSaveOn = False

    return livro, rascunho.name, "desligado pelo IVE" if ligado else "já estava desligado"


def _alvo(entrada: dict) -> Alvo:
    """
    Onde esta chamada vai mexer, no formato que o contrato do plano compara.

    Não valida nada — quem recusa endereço ruim é escrever_celulas. Aqui
    só se descreve o pedido. Item que não é dicionário vira endereço
    vazio, e endereço vazio não cabe em faixa nenhuma: cai fora do plano.
    """
    celulas = entrada.get("celulas") or []
    return Alvo(
        chave_de_arquivo(entrada["caminho"]),
        tuple(
            str(c.get("endereco", "")).upper() if isinstance(c, dict) else ""
            for c in celulas
        ),
    )


@ferramenta(
    nome="escrever_celulas",
    descricao=(
        "Escreve valores em células de uma planilha .xlsx AO VIVO, no Excel "
        "aberto na tela do usuário. Nunca mexe na original: trabalha na "
        "cópia '<nome> (rascunho IVE).xlsx' e NÃO salva — quem revisa e "
        "salva é o usuário. Use ler_planilha antes, para saber em que linha "
        "e coluna está cada coisa. Texto fica texto e número fica número; "
        "fórmulas não são aceitas. Até 100 células por chamada, na primeira aba."
    ),
    schema={
        "type": "object",
        "properties": {
            "caminho": {
                "type": "string",
                "description": "Planilha original na pasta de dados, ex: 'clientes_agosto.xlsx'",
            },
            "celulas": {
                "type": "array",
                "description": "O que escrever, na ordem em que vai acontecer na tela",
                "items": {
                    "type": "object",
                    "properties": {
                        "endereco": {"type": "string", "description": "Uma célula só, ex: 'F2'"},
                        "valor": {"type": ["string", "number"]},
                    },
                    "required": ["endereco", "valor"],
                },
            },
        },
        "required": ["caminho", "celulas"],
    },
    efeito="rascunho",
    alvo=_alvo,
)
def escrever_celulas(caminho: str, celulas: list) -> dict:
    # 1. Confere o lote INTEIRO antes de abrir o Excel. Endereço errado na
    #    célula 40 não pode ser descoberto com 39 já escritas.
    if not celulas:
        raise ErroExcel("Nenhuma célula pedida.")
    if len(celulas) > LIMITE_CELULAS:
        raise ErroExcel(
            f"{len(celulas)} células numa chamada só; o teto é "
            f"{LIMITE_CELULAS}. Divida em partes."
        )
    lote = []
    for c in celulas:
        endereco = str(c.get("endereco", "")).upper()
        valor = c.get("valor")
        if not _CELULA.match(endereco):
            raise ErroExcel(
                f"Endereço {endereco!r} recusado: aceito uma célula só, como 'F2'."
            )
        if not isinstance(valor, (str, int, float)):
            raise ErroExcel(f"O valor de {endereco} precisa ser texto ou número.")
        lote.append((endereco, valor))

    # 2. Abre o rascunho. Daqui pra frente, nada vai pro disco.
    livro, nome, autosalvamento = _abrir_rascunho(caminho)
    aba = livro.sheets[0]
    aba.activate()  # sem isto o select falha se outro livro estiver na frente

    # 3. Escreve, no ritmo de quem está assistindo. O freio NÃO é solto
    #    aqui (ver liberar): se a pessoa apertou PARAR durante a abertura,
    #    nenhuma célula sai.
    feitas = []
    for endereco, valor in lote:
        if _parar.is_set():
            break
        celula = aba.range(endereco)
        if config.EXCEL_RITMO > 0:
            celula.select()
            time.sleep(config.EXCEL_RITMO)
        celula.value = _literal(valor)
        feitas.append((endereco, valor))

    # 4. Confere: lê de volta o que escreveu. "Rodou sem erro" não é prova.
    divergentes = [e for e, v in feitas if aba.range(e).value != v]

    return {
        "rascunho": nome,
        "escritas": len(feitas),
        "pedidas": len(lote),
        "parado_pelo_usuario": len(feitas) < len(lote),
        "divergentes": divergentes,
        "autosalvamento": autosalvamento,
        "salvo": False,
        "aviso": "Nada foi salvo. O usuário revisa no Excel e salva se estiver certo.",
    }
