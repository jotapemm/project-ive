"""
Jaula de caminhos.

O modelo escolhe strings. String vira caminho de arquivo. Então toda
ferramenta que toca disco passa por aqui antes.

Bloqueia:
  - path traversal ("../../.ssh/id_rsa")
  - caminho absoluto pra fora da pasta de dados ("C:/Windows/System32/...")
  - symlink apontando pra fora
  - extensão fora da lista permitida
"""
import re

from pathlib import Path

from . import config

EXTENSOES_PERMITIDAS = {".xlsx", ".xls", ".csv", ".pdf", ".txt"}


class CaminhoRecusado(Exception):
    """Erro de segurança. É devolvido ao modelo como resultado da ferramenta."""


def caminho_seguro(caminho: str, deve_existir: bool = True) -> Path:
    if not caminho or not str(caminho).strip():
        raise CaminhoRecusado("Caminho vazio.")

    alvo = (config.DADOS / caminho).resolve()

    # resolve() já segue symlink; se o destino escapou da jaula, cai aqui.
    try:
        alvo.relative_to(config.DADOS)
    except ValueError:
        raise CaminhoRecusado(
            f"Acesso negado: '{caminho}' está fora da pasta de dados. "
            f"O IVE só lê arquivos dentro de {config.DADOS.name}/."
        )

    if alvo.suffix.lower() not in EXTENSOES_PERMITIDAS:
        raise CaminhoRecusado(
            f"Extensão '{alvo.suffix}' não permitida. "
            f"Permitidas: {sorted(EXTENSOES_PERMITIDAS)}"
        )

    if deve_existir and not alvo.is_file():
        disponiveis = [p.name for p in config.DADOS.iterdir() if p.is_file()][:20]
        raise CaminhoRecusado(
            f"Arquivo '{caminho}' não encontrado. Disponíveis: {disponiveis}"
        )

    return alvo


# --- rascunho e chave de arquivo ---------------------------------------
#
# A IVE nunca escreve na planilha original: trabalha numa cópia ao lado
# dela, com esta marca no nome. Ver ive/tools/excel.py.
MARCA_RASCUNHO = " (rascunho IVE)"


def chave_de_arquivo(caminho: str) -> str:
    """
    Um arquivo, uma chave — não importa como o modelo escreveu o nome.

    O plano aprovado diz "clientes_agosto.xlsx"; na hora de escrever, o
    modelo pode mandar "./Clientes_Agosto.xlsx" ou o nome do próprio
    rascunho. Para o contrato do plano os três são o MESMO alvo, e um
    arquivo diferente nunca pode dar a mesma chave.

    Passa pela jaula antes de tudo: caminho fora de dados/ nem vira chave.
    """
    alvo = caminho_seguro(caminho, deve_existir=False)
    # casefold() é o lower() "forte" do Unicode: serve pra comparar texto
    # ignorando maiúsculas. O Windows também ignora, então aqui também.
    if alvo.stem.casefold().endswith(MARCA_RASCUNHO.casefold()):
        original = alvo.stem[: -len(MARCA_RASCUNHO)]
        alvo = alvo.with_name(original + alvo.suffix)
    return alvo.relative_to(config.DADOS).as_posix().casefold()


# --- jaula de URIs -----------------------------------------------------
#
# Mesma ideia da jaula de caminhos, para um alvo diferente: aqui a string
# escolhida pelo modelo não vira arquivo, vira AÇÃO do sistema. O
# os.startfile abre o que receber — .exe, .bat, link — sem opinião.
#
# Por isso a regra é lista de PERMITIDOS: em vez de tentar imaginar todo
# formato perigoso e esquecer um, descrevemos o único formato aceito.

class UriRecusada(Exception):
    """Erro de segurança. É devolvido ao modelo como resultado da ferramenta."""

_URI_MUSICA = re.compile(r"^spotify:track:[A-Za-z0-9]{22}\Z")

def uri_segura(uri:str) -> str:
        if not _URI_MUSICA.match(uri or ""):
            raise UriRecusada(
                f"URI '{uri!r}'  Só aceito o formato exato "
                "spotify:track: seguido de 22 letras ou números."
            )
        return uri