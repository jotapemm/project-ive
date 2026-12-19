"""
Motor local: modelo aberto rodando na sua máquina via Ollama.

Zero API externa, zero fatura, funciona sem internet. Os dados de cliente
não saem do PC — o que, num escritório contábil, não é detalhe.

O preço disso é honesto e vale saber antes:

  * Um modelo de 3-4B é MUITO pior que o Claude em chamar ferramenta.
    Ele inventa nome de ferramenta, erra o schema, entra em loop. O
    registry barra tudo isso (ferramenta que não existe não executa), mas
    o resultado é o agente falhando mais.
  * Sem GPU dedicada a conta roda na CPU. Espere alguns tokens por segundo,
    não dezenas.
  * Não tem cache de prompt: o cardápio é reprocessado a cada volta. Como
    não custa dinheiro, custa só tempo.
"""

import json
import uuid
from typing import Any

import httpx

from .. import config
from .base import Chamada, ErroDeMotor, Resposta


def instalados(prazo: float = 5.0) -> list[str]:
    """Os modelos baixados no Ollama, pelo nome. ErroDeMotor se ele não responde."""
    url = config.OLLAMA_URL.rstrip("/")
    try:
        r = httpx.get(f"{url}/api/tags", timeout=prazo)
        r.raise_for_status()
        # Ler a resposta também fica aqui dentro: outro programa naquela
        # porta responde 200 com qualquer coisa.
        return [m["name"] for m in r.json().get("models") or []]
    except Exception:
        raise ErroDeMotor(
            f"Ollama não respondeu em {url}. Abra o app do Ollama "
            "(ou rode 'ollama serve') e tente de novo."
        )


class MotorLocal:
    nome = "local"

    def __init__(self, modelo: str | None = None) -> None:
        self._url = config.OLLAMA_URL.rstrip("/")
        self._modelo = modelo or config.MODELO_LOCAL
        # Timeout generoso: numa CPU sem GPU uma resposta demora mesmo.
        self._http = httpx.Client(timeout=httpx.Timeout(600.0, connect=5.0))
        self._conferir(exato=bool(modelo))

    @property
    def descricao(self) -> str:
        return f"local · {self._modelo}"

    def _conferir(self, exato: bool) -> None:
        """Falha cedo e com instrução, em vez de estourar no meio da tarefa."""
        baixados = instalados()
        if exato:
            # Escolhido na tela: ou é este, ou é erro. Aceitar o irmão de
            # família só adiaria o 404 do Ollama para o meio da tarefa.
            tem = self._modelo in baixados
        else:
            # No padrão do config, 'qwen3:4b' e 'qwen3:4b-instruct' contam
            # como o mesmo pedido.
            familia = self._modelo.split(":")[0]
            tem = any(m.split(":")[0] == familia for m in baixados)
        if not tem:
            raise ErroDeMotor(
                f"Modelo '{self._modelo}' não está baixado. "
                f"Rode: ollama pull {self._modelo}\n"
                f"Instalados: {baixados or 'nenhum'}"
            )

    def abrir(self, pedido: str) -> list:
        return [
            {"role": "system", "content": config.PROMPT_SISTEMA},
            {"role": "user", "content": pedido},
        ]

    def anotar_pedido(self, historico: list, texto: str) -> None:
        # O Ollama aceita duas mensagens 'user' seguidas, então aqui não
        # tem o malabarismo da nuvem: é sempre uma mensagem nova.
        historico.append({"role": "user", "content": texto})

    @staticmethod
    def _traduzir_cardapio(ferramentas: list[dict]) -> list[dict]:
        """
        Mesmo JSON Schema, outra embalagem.

        A Anthropic chama de 'input_schema'; o Ollama segue o formato da
        OpenAI e chama de 'parameters'. Só isso muda.
        """
        return [
            {
                "type": "function",
                "function": {
                    "name": f["name"],
                    "description": f["description"],
                    "parameters": f["input_schema"],
                },
            }
            for f in ferramentas
        ]

    def conversar(self, historico: list, ferramentas: list[dict],
                  so_texto: bool = False) -> Resposta:
        # Modo conversa: cardápio vazio. Aqui não há cache a preservar, e
        # tirar as ~2500 fichas do cardápio é a maior economia de tempo que
        # existe num modelo rodando na CPU.
        if so_texto:
            ferramentas = []
        try:
            bruta = self._http.post(
                f"{self._url}/api/chat",
                json={
                    "model": self._modelo,
                    "messages": historico,
                    "tools": self._traduzir_cardapio(ferramentas),
                    "stream": False,
                    # Modelos da família qwen3 vêm com raciocínio LIGADO, e
                    # na CPU é ele que domina o relógio. Ver config.
                    "think": config.PENSAR_LOCAL,
                    "options": {"num_predict": config.MAX_TOKENS,
                                "num_ctx": config.CONTEXTO_LOCAL},
                },
            )
            bruta.raise_for_status()
        except httpx.ConnectError:
            raise ErroDeMotor("O modelo local está desligado. Abra o Ollama e peça de novo.")
        except httpx.TimeoutException:
            raise ErroDeMotor("O modelo local demorou demais e eu desisti. "
                              "Tente um pedido menor, ou feche outros programas pesados.")
        except httpx.HTTPStatusError as e:
            # O Ollama explica o erro no corpo ("model requires more system memory").
            try:
                motivo = str(e.response.json()["error"])
            except (ValueError, KeyError, TypeError):
                motivo = f"erro {e.response.status_code}"
            if "context size" in motivo:
                raise ErroDeMotor("Esta conversa ficou grande demais para o modelo local. "
                                  "Comece outra em Novo e peça de novo.")
            raise ErroDeMotor(f"O modelo local não conseguiu responder: {motivo}.")
        except httpx.HTTPError as e:
            raise ErroDeMotor(f"Perdi a conexão com o modelo local no meio da resposta ({e}).")

        dados = bruta.json()
        msg = dados.get("message", {}) or {}
        # Há versões do qwen3 que raciocinam mesmo com think=False, e o
        # texto vem colado na resposta, fechado por </think>. Sai daqui, e
        # não só da tela: no histórico ele comeria a janela da conversa.
        if "</think>" in (msg.get("content") or ""):
            msg = {**msg, "content": msg["content"].rpartition("</think>")[2].strip()}

        r = Resposta(
            bruto=msg,
            texto=(msg.get("content") or "").strip(),
            tokens_in=dados.get("prompt_eval_count", 0) or 0,
            tokens_out=dados.get("eval_count", 0) or 0,
        )

        # O Ollama não devolve id de chamada; o loop precisa de um pra casar
        # pedido com resultado, então geramos aqui.
        for tc in msg.get("tool_calls") or []:
            fn = tc.get("function", {}) or {}
            argumentos = fn.get("arguments") or {}
            if isinstance(argumentos, str):  # alguns modelos devolvem string
                try:
                    argumentos = json.loads(argumentos)
                except json.JSONDecodeError:
                    argumentos = {}
            r.chamadas.append(Chamada(
                id=f"local_{uuid.uuid4().hex[:12]}",
                nome=fn.get("name", ""),
                entrada=argumentos,
            ))

        if r.chamadas:
            r.parada = "ferramenta"
        elif dados.get("done_reason") == "length":
            r.parada = "truncado"
            r.detalhe = f"bateu o teto de {config.MAX_TOKENS} tokens"
        return r

    def anotar_resposta(self, historico: list, resposta: Resposta) -> None:
        historico.append({"role": "assistant", **resposta.bruto})

    def anotar_resultados(
        self, historico: list, resultados: list[tuple[Chamada, Any, bool]]
    ) -> None:
        # Formato OpenAI: um turno 'tool' por resultado, não um só agrupando.
        for chamada, saida, _ in resultados:
            historico.append({
                "role": "tool",
                "tool_name": chamada.nome,
                "content": json.dumps(saida, ensure_ascii=False, default=str),
            })
