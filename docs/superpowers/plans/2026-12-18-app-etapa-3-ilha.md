# App de Windows, etapa 3: a ilha — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a IVE numa faixa no topo da tela, por cima dos outros programas, na mesma conversa da janela grande; e o rosto seguindo o mouse sem travar, com menos memória.

**Architecture:** a ilha é uma segunda página da mesma interface (`ui/ilha.html`), numa janela do Electron sem moldura, transparente e que não recebe foco. As duas telas montam a conversa a partir dos mesmos eventos do servidor (`conversa.ts`, conta pura), e combinam qual é a sessão atual pelo `localStorage`, que as duas dividem. A casca cuida de lugar, atalho, tela cheia e avisos.

**Tech Stack:** Electron 45, React 19, Vite 6 (duas páginas), FastAPI (SSE), `node --test`, pytest.

**Spec:** [2026-12-18-app-windows-design.md](../specs/2026-12-18-app-windows-design.md), seções "A ilha" e "A conversa, compartilhada".

## Global Constraints

- A ilha nunca tira o cursor de quem está digitando. O foco só vai para ela quando a pessoa clica para escrever ou aperta o atalho com uma pergunta aberta.
- Atalho: `Ctrl + Alt + I`, trocável. É de apertar, e não de segurar: aperta e ouve; aperta de novo, ou 2 segundos de silêncio, e entende; Esc cancela.
- Plano se aprova na ilha só com até três passos, sem limite e sem nada pendente da pessoa. O que saiu do plano se decide na janela.
- "Sim" falado não aprova.
- Programa em tela cheia esconde a ilha, menos quando ela está roxa.
- A versão de navegador continua igual: uma aba, uma conversa, que termina ao fechar.
- Só a tela em que a pessoa pediu fala a resposta em voz alta.

## Decisões deste plano

- **Quem guarda a sessão atual é o `localStorage`**, e não a casca: as duas páginas têm a mesma origem, e o evento `storage` já avisa a outra. Uma ponte a menos.
- **Quieta, a ilha é só o rosto.** O atalho aparece nos primeiros segundos e quando o mouse passa: parada o dia inteiro em cima do Excel, uma faixa larga atrapalharia.
- **Tela cheia quem sabe é o Windows**, por uma chamada que o Electron não tem. O Python pergunta (`ive/janela.py`), e a casca consulta a cada 2 segundos, só com a ilha à vista.

## Review Focus

1. Digitar no Excel enquanto a ilha aparece, muda de tamanho e fica roxa: nenhuma tecla se perde.
2. "Novo" numa tela com a outra no meio de um trabalho: as duas voltam ao começo, sem erro.
3. O monitor em que a ilha estava é desligado: ela aparece no principal, e não fora da tela.
4. Atalho já usado por outro programa: a pessoa fica sabendo, e troca nos Ajustes.
5. Abrir a ilha com a conversa já andando: ela mostra o estado de agora, sem comemorar nem falar o que já passou.

---

### Tarefa 0: o que o dono achou usando

- [x] O rosto desenhava a 25 quadros por segundo seguindo o mouse (medido). Volta a 60 enquanto o mouse anda, e acorda na hora
- [x] O `numpy` reserva 224 MB para oito threads de conta que a IVE não usa. Uma basta (`OPENBLAS_NUM_THREADS=1`, em `ive/app.py`)

### Tarefa 1: o servidor conta para duas telas

**Files:** Modify `ive/sessao.py`, `ive/loop.py`, `ive/plano.py`, `ive/servidor.py`; Create `ive/janela.py`; Test `tests/test_sessao.py`, `tests/test_plano.py`, `tests/test_servidor.py`

**Interfaces — Produces:** evento `pedido {texto}` antes do `rodando`; `ferramenta` ganha `passo: int|null`; `GET /sessoes/{id}/eventos?seguir=1` não fecha entre um turno e outro; `GET /sessoes` ganha `eventos` (quantos já houve); `GET /tela-cheia` → `{"cheia": bool}`

### Tarefa 2: a conversa num arquivo só dela

**Files:** Create `ui/src/conversa.ts`, `ui/src/sessao.ts`, `ui/testes/conversa.test.ts`; Modify `ui/src/App.tsx`, `ui/src/api.ts`

**Interfaces — Produces:**
- `conversa.ts`: `aplicar(conversa, evento): Conversa`, `pendenteDe(mensagens)`, `cabeNaIlha(pergunta)`, `estacoes(conversa)`
- `sessao.ts`: `useSessao({modelo, modo, aoVivo})` → conversa + `enviar`, `parar`, `responder`, `novo`, `anexar`, `avisar`

### Tarefa 3: a casca

**Files:** Create `app/ilha.mjs`, `app/ajustes.mjs`, `app/ponte.cjs`, `app/testes/ilha.test.mjs`, `app/testes/ajustes.test.mjs`; Modify `app/principal.mjs`

**Interfaces — Produces:** `window.ive` nas telas: `ilha.{tamanho, focar, arrastar, soltar, menu, vez, ouvindo}`, `janela.mostrar`, `ajustes.{ler, mudar}`, `ao(nome, fazer)` para `atalho`, `cancelar`, `foco` e `ajustes`

### Tarefa 4: a ilha

**Files:** Create `ui/ilha.html`, `ui/src/ilha.tsx`, `ui/src/Faixa.tsx`, `ui/src/ilha.css`, `ui/src/base.css`, `ui/src/escuta.ts`, `ui/src/atalho.ts` e os testes; Modify `ui/src/microfone.ts`, `ui/src/Barra.tsx`, `ui/vite.config.ts`

### Tarefa 5: conferir

- [x] Suítes; no app de verdade: as duas telas na mesma conversa, foco preservado num programa ao lado, atalho, silêncio, Esc, aprovar na ilha, plano grande, arrastar, esconder, tela cheia, atalho ocupado, "Novo" cruzado
- [x] Memória e processador, parado e trabalhando, anotados no PR
- [x] Revisão, README, PR
