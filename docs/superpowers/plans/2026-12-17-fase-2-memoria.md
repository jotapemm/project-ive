# Fase 2 — a memória da IVE · Plano de implementação

**Objetivo:** a IVE lembra do que já passou por ela e repete o que deu certo, sem gastar token de nuvem.

**Desenho:** `docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md`, seção 5.7.

## Ajustes ao desenho

- **Memória nossa, e não a ferramenta da Anthropic** (`memory_20250818`). Aquela só existe com o Claude, e a IVE precisa funcionar só com o modelo local. Aprovado pelo dono em 17/12/2026.
- **Quem escreve a receita é o código, e não o modelo.** O plano aprovado já traz os passos com ferramenta, arquivo e faixa, e o log já diz o que rodou. Montar a receita a partir disso é de graça, sai sempre no formato e não depende de um modelo pequeno redigir bem.
- **Notas de conhecimento ficam para a fase 3**, junto com a pesquisa web, que é de onde elas vêm.

## Regras

- Tudo tem que funcionar com `IVE_MOTOR=local`. Nenhum teste chama modelo.
- Guarda sempre, sem perguntar e sem avisar o usuário.
- Receita não leva dado de cliente: CNPJ, e-mail ou valor é recusado na gravação.
- Receita não autoriza nada. Ela só ajuda a propor o plano, que a pessoa continua aprovando.
- Memória mora fora de `dados/`, e nunca vai para o git.

## Tarefa 1: histórico consultável — feita

`ive/tools/historico.py`, `logdb.passado()`, uma linha no prompt. Testes em `tests/test_historico.py`.

`consultar_historico(busca="", mes="")` → `{hoje, total, palavras_nao_encontradas, achados[]}`

## Tarefa 2: receitas

**Arquivos:** `ive/receitas.py`, `ive/tools/receitas.py`, `tests/test_receitas.py`; `IVE_MEMORIA` em `config.py`.

- `montar(pedido, plano) -> Receita`: nome, pedidos que a disparam, passos com lacunas (`{mes}`, `{arquivo}`), giros.
- `guardar(receita)`: um arquivo JSON por receita; recusa o que tiver cara de dado de cliente.
- `procurar_receita(pedido)`, ferramenta de leitura: a receita mais parecida, ou nada.

Testes: mês e nome de arquivo viram lacuna; CNPJ, e-mail e valor são recusados; o mesmo trabalho com outro mês cai na mesma receita; arquivo estragado não derruba a busca.

## Tarefa 3: aprender no fim da conversa

**Arquivos:** `ive/sessao.py`, `ive/receitas.py`, `tests/test_receitas.py`.

Ao encerrar a sessão, cada plano aprovado vira um giro:

- **acerto:** todos os passos rodaram e a conferência não achou divergência;
- **correção:** a pessoa recusou um passo ou mandou refazer. Pesa mais que acerto;
- **nada:** parado, com erro ou pela metade.

Testes: plano recusado não vira receita; parar no meio não conta como acerto; falha ao aprender não impede a sessão de encerrar.

## Tarefa 4: suporte da iPEX

**Arquivos:** `ive/memoria.py` (linha de comando), `tests/test_memoria.py`.

`python -m ive.memoria listar | ver <nome> | apagar <nome> | esquecer "<cliente>"`

`esquecer` apaga também do log o que citar aquele cliente (LGPD), mostra antes o que vai sumir e só então pede confirmação.

## Atenção especial da revisão

1. Uma busca nunca traz a própria pergunta nem o resultado de outra busca.
2. Texto malicioso lido de um PDF volta pelo histórico: ele não pode autorizar escrita nenhuma.
3. O que volta cabe na janela do modelo local (8192 fichas).
4. Receita aprendida de um erro não pode ganhar da que foi corrigida.
