"""
A ferramenta da tabela de envios. Só lê — ver ive/envios.py.

O modelo escolhe a rotina pelo NOME e diz o mês. Caminho de pasta ou de
planilha ele não passa: isso está na configuração da empresa, escrita por
uma pessoa.
"""

from .. import envios
from ..registry import ferramenta


@ferramenta(
    nome="preparar_envios",
    tabela=True,
    # Vem com os problemas na frente. Na CPU, cada mil letras custam mais de 10 s.
    teto=1500,
    descricao=(
        "Monta a tabela de envios de boletos do mês: cada cliente da planilha "
        "de controle, o boleto achado na pasta, valor, vencimento, e-mail e se "
        "está pronto ou o que falta. Use quando pedirem para preparar, conferir "
        "ou listar os envios ('prepara a compensação de dezembro'). Só lê; não "
        "manda e-mail."
    ),
    schema={
        "type": "object",
        "properties": {
            "rotina": {
                "type": "string",
                "description": "Nome da rotina, ex: 'compensacao'",
            },
            "mes": {
                "type": "string",
                "description": "Mês de competência, ex: '2026-12' ou 'dezembro'",
            },
        },
        "required": ["rotina", "mes"],
    },
)
def preparar_envios(rotina: str, mes: str) -> dict:
    return envios.preparar(rotina, mes)
