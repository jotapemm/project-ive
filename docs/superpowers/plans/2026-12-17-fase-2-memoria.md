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

## Tarefa 2: receitas — feita

`ive/receitas.py`, `ive/texto.py`, `IVE_MEMORIA` em `config.py`. Testes em `tests/test_receitas.py`.

- Um arquivo JSON por receita, em `memoria/receitas/` (fora do git).
- Mês, ano, data e última linha viram lacuna. CNPJ, CPF, e-mail e valor também: trocar por lacuna protege igual e não joga a receita fora.
- **Limite conhecido:** nome de cliente escrito no pedido não é reconhecido e fica na receita. A tarefa 4 apaga.
- **Não virou ferramenta.** A receita vai pronta junto do pedido, porque cada ida a mais ao modelo local custa dezenas de segundos. O uso fica no log, como `(receita)`.

## Tarefa 3: aprender no fim da conversa — feita

`Tarefa.giros` em `ive/loop.py`, `Sessao.encerrar` em `ive/sessao.py`.

- **acerto:** todo passo que escreve rodou e a conferência bateu;
- **correção:** a fala seguinte reclamou ("não, era a G", "refaz"). Vale por dois acertos;
- **nada:** recusado, parado, com erro ou pela metade.

**Limite conhecido:** se o servidor cair com a conversa aberta, ela não ensina nada.

## Tarefa 4: suporte da iPEX — feita

**Arquivos:** `ive/memoria.py` (linha de comando), `tests/test_memoria.py`.

`python -m ive.memoria listar | ver <nome> | apagar <nome> | esquecer "<cliente>"`

`esquecer` apaga também do log o que citar aquele cliente (LGPD), mostra antes o que vai sumir e só então pede confirmação.

- Sai a conversa inteira, e não só a fala que cita: a resposta de "e o CNPJ dele?" também é dado do cliente.
- O nome some de dentro do arquivo do banco, e não só da busca.
- Corrigir é editar o JSON que o `ver` aponta. Receita que ficar torta é ignorada.
- **Fora do alcance:** arquivos em `dados/` e cópias de segurança (OneDrive, backup). A ferramenta avisa.

## Atenção especial da revisão

1. Uma busca nunca traz a própria pergunta nem o resultado de outra busca.
2. Texto malicioso lido de um PDF volta pelo histórico: ele não pode autorizar escrita nenhuma.
3. O que volta cabe na janela do modelo local (8192 fichas).
4. Receita aprendida de um erro não pode ganhar da que foi corrigida.
