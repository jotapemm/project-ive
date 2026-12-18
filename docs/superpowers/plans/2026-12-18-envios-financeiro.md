# Envios do financeiro, etapa 1 — Plano

**Objetivo:** a tabela de envios da compensação, só lendo.
**Desenho:** `docs/superpowers/specs/2026-12-18-envios-financeiro-design.md`.

## Regras globais

- Nenhum teste chama modelo nem toca o servidor: planilha e PDFs são gerados no teste.
- Nada é gravado fora de `memoria/`, `logs/` e da pasta de testes.
- Saída da ferramenta cabe no qwen: linhas curtas, sem texto do PDF.

## Atenção da revisão

1. Fator de vencimento reiniciou em 22/02/2025: boleto velho e novo dão a mesma data base errada.
2. Célula de e-mail com vários endereços separados por `;`, `,`, espaço ou quebra de linha.
3. Valor na planilha como texto, número ou fórmula sem cache.
4. Dois PDFs com o mesmo código para o mesmo cliente (reemissão).
5. Aba com acento ou espaço sobrando ("MARÇO ").

## Tarefa 1 — ler o boleto: `ive/boleto.py`

- `ler(texto: str, referencia: date) -> Boleto | None` — `Boleto(valor: Decimal, vencimento: date, documentos: frozenset[str])`; `documentos(texto) -> frozenset[str]` (CNPJ e CPF, só dígitos).
- Vencimento: das duas bases (07/10/1997 e 22/02/2025 com fator 1000), a mais perto de `referencia`.
- Testes em `tests/test_boleto.py`: valor e vencimento de uma linha conhecida; base nova e antiga; sem linha digitável → None; CNPJ sem máscara.

## Tarefa 2 — a tabela: `ive/envios.py`

- `Rotina` lida de `config.ENVIOS` (JSON): `planilha`, `pasta`, `codigo` (`"BOL HC{mm}{aaaa}"`, casado no começo do nome), `colunas` (cliente, cnpj, valor, vencimento, email), `aba` (`"{MES}"`).
- `preparar(nome: str, competencia: str) -> dict` com `competencia`, `linhas`, `contagem`, `boletos_sem_cliente`.
- Testes em `tests/test_envios.py` cobrindo cada situação e os itens da revisão.
- Achado no teste real: `BAIXA BOL ...` e `NFS BOL ...` têm o mesmo código e não são boleto — o código casa só no começo do nome.
- `ler_mes` sai de `tools/historico.py` para `texto.py`, para `envios.py` não importar uma ferramenta.

## Tarefa 3 — a ferramenta: `ive/tools/envios.py`

- `preparar_envios(rotina, competencia)`, efeito `leitura`. Rotina desconhecida devolve as que existem.
- Teste: o modelo de roteiro chama e recebe a tabela; nome de rotina com caminho é recusado.
