"""Motor de nuvem: API da Anthropic. Custa por token, mas é bem melhor."""

import json
from typing import Any

from anthropic import ( 
    Anthropic,
    APIConnectionError,
    APIStatusError,
    AuthenticationError,
    RateLimitError
)

from .. import config
from .base import Chamada, ErroDeMotor, Resposta


def _contar(uso, campo: str) -> int:
    """usage traz None em vez de 0 quando o campo não se aplica."""
    return getattr(uso, campo, None) or 0


class MotorNuvem:
    nome = "anthropic"

    def __init__(self, modelo: str | None = None) -> None:
        # O nome chega de fora, por HTTP, e aqui modelo é preço: só passa o
        # que o dono configurou. Por isso também não é guardado — a chamada
        # à API continua lendo do config.
        if modelo and modelo != config.MODELO:
            raise ErroDeMotor(
                f"O modelo '{modelo}' não está liberado na nuvem. Aqui só "
                f"'{config.MODELO}', que é o definido em IVE_MODELO."
            )
        if not config.API_KEY:
            raise ErroDeMotor(
                "ANTHROPIC_API_KEY não encontrada. Copie .env.example para "
                ".env e preencha a chave — ou use IVE_MOTOR=local."
            )
        self._cliente = Anthropic(api_key=config.API_KEY)
        # A API casa cache por PREFIXO, e monta na ordem
        # ferramentas -> sistema -> mensagens. Marcar o fim do sistema
        # portanto guarda o cardápio junto, que é o pedaço reenviado a
        # cada volta do loop. Leitura de cache custa ~10% do normal.
        self._sistema = [{
            "type": "text",
            "text": config.PROMPT_SISTEMA,
            "cache_control": {"type": "ephemeral"},
        }]

    @property
    def descricao(self) -> str:
        return f"anthropic · {config.MODELO}"

    def abrir(self, pedido: str) -> list:
        return [{"role": "user", "content": pedido}]

    def anotar_pedido(self, historico: list, texto: str) -> None:
        """
        A pessoa falou de novo. Normalmente vira uma mensagem 'user' nova.

        Mas a API recusa com 400 duas mensagens 'user' seguidas, e às vezes
        o histórico já termina na vez da pessoa: o turno anterior parou no
        meio (PARAR, resposta cortada) e a última mensagem é dela — os
        resultados de ferramenta, ou o próprio pedido. Aí o texto novo
        entra NA MESMA mensagem, como mais um bloco, no fim: a API exige
        que os tool_result venham antes de qualquer texto.
        """
        if not historico or historico[-1]["role"] != "user":
            historico.append({"role": "user", "content": texto})
            return
        ultima = historico[-1]
        if isinstance(ultima["content"], str):
            ultima["content"] = [{"type": "text", "text": ultima["content"]}]
        ultima["content"].append({"type": "text", "text": texto})

    def conversar(self, historico: list, ferramentas: list[dict],
                  so_texto: bool = False) -> Resposta:
        # O motor TRADUZ: nada de exceção da biblioteca da Anthropic sai
        # daqui. Quem chama só conhece ErroDeMotor — é o que permite o
        # loop e o servidor não saberem que a Anthropic existe.
        try:
            bruta = self._cliente.messages.create(
                model=config.MODELO,
                max_tokens=config.MAX_TOKENS,
                system=self._sistema,
                tools=ferramentas,
                # Modo conversa: o cardápio continua indo — mudar a lista de
                # ferramentas jogaria o cache fora —, mas travado. Com
                # "none" a API não deixa o modelo pedir nenhuma. Trocar o
                # tool_choice mantém o cache do cardápio e do prompt.
                tool_choice={"type": "none" if so_texto else "auto"},
                messages=historico,
            )
        except AuthenticationError:
            raise ErroDeMotor(
                "A ANTHROPIC_API_KEY foi recusada (401). Ela existe e tem o "
                "formato certo, mas não vale — revogada, expirada, ou de "
                "outra organização. Gere outra em "
                "console.anthropic.com/settings/keys, ou rode sem custo com "
                "IVE_MOTOR=local."
            )
        except RateLimitError:
            raise ErroDeMotor(
                "Limite de requisições atingido (429). Espere alguns "
                "segundos e tente de novo."
            )
        except APIConnectionError as e:
            raise ErroDeMotor(f"Não consegui falar com a Anthropic: {e}")
        except APIStatusError as e:
            raise ErroDeMotor(f"A Anthropic recusou o pedido({e.status_code}): {e.message}")
        
            
        r = Resposta(
            bruto=bruta.content,
            # input_tokens conta só o que NÃO veio do cache. O prompt real
            # é a soma dos três campos.
            tokens_in=bruta.usage.input_tokens,
            tokens_out=bruta.usage.output_tokens,
            cache_criacao=_contar(bruta.usage, "cache_creation_input_tokens"),
            cache_leitura=_contar(bruta.usage, "cache_read_input_tokens"),
        )
        r.texto = "\n".join(
            b.text for b in bruta.content if b.type == "text"
        ).strip()

        if bruta.stop_reason == "max_tokens":
            r.parada = "truncado"
            r.detalhe = (
                f"bateu o teto de {config.MAX_TOKENS} tokens (o raciocínio "
                "interno conta junto com o texto)"
            )
        elif bruta.stop_reason == "refusal":
            r.parada = "recusado"
            categoria = getattr(bruta.stop_details, "category", None)
            r.detalhe = f"categoria: {categoria}" if categoria else ""
        elif bruta.stop_reason == "tool_use":
            r.parada = "ferramenta"
            r.chamadas = [
                Chamada(id=b.id, nome=b.name, entrada=b.input)
                for b in bruta.content if b.type == "tool_use"
            ]
        return r

    def anotar_resposta(self, historico: list, resposta: Resposta) -> None:
        # Devolve os blocos crus — inclusive os de raciocínio, que a API
        # exige de volta intactos no turno seguinte.
        historico.append({"role": "assistant", "content": resposta.bruto})

    def anotar_resultados(
        self, historico: list, resultados: list[tuple[Chamada, Any, bool]]
    ) -> None:
        # Todos os resultados vão numa ÚNICA mensagem. Espalhar em várias
        # ensina o modelo a parar de pedir ferramentas em paralelo.
        historico.append({
            "role": "user",
            "content": [
                {
                    "type": "tool_result",
                    "tool_use_id": chamada.id,
                    "content": json.dumps(saida, ensure_ascii=False, default=str),
                    "is_error": eh_erro,
                }
                for chamada, saida, eh_erro in resultados
            ],
        })
