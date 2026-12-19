# App de Windows, etapa 4: o painel — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a pessoa vê o trabalho acontecendo: o plano vivo à direita, a tabela conferida embaixo, a contagem de verdade, as rotinas da empresa e as conversas antigas. Quem acompanha automação vê também o terminal e o mapa.

**Architecture:** três eventos novos no servidor (`andamento`, `dados`, `lembrou`) alimentam a mesma conta pura da conversa (`conversa.ts`). O mapa e as conversas antigas vêm do registro (SQLite), por duas rotas de leitura, e por isso valem igual para hoje e para três meses atrás.

**Tech Stack:** o mesmo. Nenhuma dependência nova.

**Spec:** [2026-12-18-app-windows-design.md](../specs/2026-12-18-app-windows-design.md), seções "Eventos novos no servidor", "A janela grande" e "O rosto".

## Global Constraints

- A contagem é do código, e nunca do modelo. Sem contagem, aparece o passo e o tempo; porcentagem, nunca.
- A tabela sai do resultado da ferramenta, direto para a tela. O modelo não a escreve.
- Tabela, terminal e mapa são só leitura.
- Verde, amarelo e vermelho só como quadradinho de situação, com o nome ao lado.
- O modo avançado só muda o que aparece. Não é segurança e não tem senha.
- Janela mínima de 960 × 640. Estreita, o plano vira uma aba.
- Nenhum dado de cliente em teste, exemplo ou commit.

## Decisões deste plano

- **O plano se aprova no cartão**, na conversa, e só depois de aprovado aparece à direita, andando. Dois lugares para aprovar a mesma coisa confundiriam.
- **O painel da direita também aparece sem plano** quando a tabela tem situações: é onde fica a contagem, e clicar nela filtra a tabela.
- **A chave do modo avançado entra aqui**, e não na etapa 5: sem ela não haveria como esconder o terminal de quem não o quer.
- **No perfil simples, as linhas de código somem da conversa.** No lugar fica uma frase ("Lendo a planilha", "conferindo boletos, 9 de 13").
- **O resultado de uma tabela vai inteiro para o registro.** O corte em 4 mil letras, que vale para o resto, deixaria a tabela de uma conversa antiga pela metade.

## Review Focus

1. A planilha muda e a pessoa pede de novo: acende só a linha que mudou.
2. Conversa antiga de antes desta etapa, com a saída cortada: diz que a tabela não ficou guardada, e não quebra.
3. Abrir uma conversa antiga com um trabalho andando: o trabalho continua, e dá para voltar a ele.
4. Pedido com anexo: o título da conversa é o que a pessoa escreveu, e não a lista de arquivos.
5. 960 × 640 com tabela, plano e modo avançado: nada cortado, e a caixa de texto à vista.

---

### Tarefa 1: o servidor conta

**Files:** Create `ive/andamento.py`, `tests/test_andamento.py`, `tests/test_conversas.py`; Modify `ive/envios.py`, `ive/registry.py`, `ive/loop.py`, `ive/sessao.py`, `ive/logdb.py`, `ive/receitas.py`, `ive/servidor.py`, `ive/tools/envios.py`, `ive/tools/planilha.py`

**Interfaces — Produces:**
- todo evento leva `t` (segundos desde 1970)
- `andamento {feitos, total, oque}`, `dados {nome, resultado}`, `lembrou {texto}`
- `GET /conversas` → `[{sessao, titulo, quando, turnos}]`; `GET /conversas/{sessao}` → `{sessao, turnos: [...]}` com chamadas e decisões
- `GET /rotinas` → `[{nome, titulo, pedido}]`

### Tarefa 2: a conta da tela

**Files:** Create `ui/src/dados.ts`, `ui/src/registro.ts` e os testes; Modify `ui/src/conversa.ts`, `expressao.ts`, `frases.ts`, `api.ts`

### Tarefa 3: o painel

**Files:** Create `ui/src/PainelPlano.tsx`, `Base.tsx`, `Tabela.tsx`, `Terminal.tsx`, `Mapa.tsx`, `Antiga.tsx`, `painel.css`; Modify `App.tsx`, `Barra.tsx`, `Presenca.tsx`, `Faixa.tsx`

### Tarefa 4: conferir

- [x] Suítes; no app de verdade, com planilha e boletos inventados: contagem andando, tabela, filtro, linha que mudou, plano vivo, terminal, mapa, conversa antiga, rotinas, 960 × 640, e as duas telas juntas
- [x] Revisão, README, PR
