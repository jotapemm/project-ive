# App de Windows, etapa 1: o programa abre — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** a IVE abre com dois cliques, com a interface atual dentro, sem terminal e sem navegador.

**Architecture:** o Electron (`app/`) liga `python -m ive.app`, que escolhe uma porta livre, avisa qual é e atende só quem mostra o crachá. A tela vem de `ui/dist` por um endereço próprio (`ive-app://tela/`), e o que começa com `/api` é repassado ao Python com o crachá. Quem decide coisa testável fica em arquivo que não importa o Electron.

**Tech Stack:** Electron 45, JavaScript em módulos (`.mjs`, sem compilar), FastAPI/uvicorn, `node --test`, pytest.

**Spec:** `docs/superpowers/specs/2026-12-18-app-windows-design.md` (etapa 1 de 6)

## Global Constraints

- Sem a variável `IVE_CRACHA`, o servidor se comporta exatamente como hoje.
- O servidor escuta só em `127.0.0.1`.
- O crachá vai por variável de ambiente, nunca na linha de comando (a lista de processos mostra a linha).
- As telas rodam com `contextIsolation`, `sandbox` e sem `nodeIntegration`.
- A única permissão concedida à tela é o microfone.
- A versão de navegador continua funcionando. `ui/` não muda nesta etapa.
- Textos em português, na língua do escritório. Um arquivo por commit, `(tag) Descrição.`

## Review Focus

1. `.venv` ou `ui/dist` faltando: a pessoa lê o que falta, e não uma janela branca. (Tarefas 2 e 3)
2. Pasta do projeto com espaço, acento e ponto (`OneDrive\Área de Trabalho\.IVE`): abre igual. (Tarefas 2 e 3)
3. Endereço torto (`/..%5c.env`, `/%`): nada fora de `ui/dist` sai pela tela. (Tarefa 3)
4. O app morre pelo Gerenciador de Tarefas: o Python morre junto. (Tarefa 1)
5. O Python cai de novo logo depois de religar: a IVE para de tentar e explica, sem ficar num laço. (Tarefa 2)

---

### Tarefa 1: o servidor que o app liga

**Files:**
- Create: `ive/cracha.py`, `ive/app.py`, `tests/test_app.py`
- Modify: `ive/config.py` (`CRACHA = os.getenv("IVE_CRACHA", "")`), `ive/servidor.py` (camada do crachá e `GET /sessoes`), `ive/sessao.py` (`abertas()`)

**Interfaces — Produces:**
- cabeçalho `X-IVE-Cracha`; sem ele ou errado → `401 {"detail": "Este servidor só atende o aplicativo da IVE."}`
- `python -m ive.app` imprime uma linha `IVE_PORTA=<número>` quando já pode ser chamado e encerra quando o stdin fecha
- `GET /sessoes` → `[{"id": str, "estado": str}]`

- [x] **1. Testes que falham** em `tests/test_app.py`: `test_sem_cracha_configurado_atende_todo_mundo` (200), `test_sem_cabecalho_recusa` (401), `test_cracha_errado_recusa` (401, inclusive com acento), `test_cracha_certo_atende` (200), `test_lista_as_sessoes_abertas` (id e estado `pronta`; some depois do DELETE), `test_processo_avisa_a_porta_e_morre_com_o_pai` (subprocesso real: lê a porta, 401 sem crachá, 200 com ele, fecha o stdin e o processo termina em até 10 s)
- [x] **2.** `python -m pytest tests/test_app.py -q` → falha por não existir `ive.app`
- [x] **3.** Implementar. O crachá é uma camada ASGI pura (`class Cracha: __init__(app, valor=None)`), e não `BaseHTTPMiddleware`, que seguraria o SSE. Comparar com `hmac.compare_digest` em bytes. `ive/app.py` faz o `bind` na porta 0 e entrega o socket pronto ao uvicorn: assim a porta nunca é de outro.
- [x] **4.** `python -m pytest -q` → tudo passa
- [x] **5.** Commits, um por arquivo

### Tarefa 2: ligar, vigiar e desligar o Python

**Files:** Create `app/servidor.mjs`, `app/testes/servidor.test.mjs`, `app/package.json`

**Interfaces — Produces:** `class Servidor extends EventEmitter`
- `constructor({ raiz, registro, ligar = spawn, buscar = fetch, agora = Date.now })`
- `estado: { fase: "abrindo" | "pronto" | "falhou", motivo: string }`, evento `"estado"`
- `porta: number`, `cracha: string` (32 bytes em hexadecimal, novo a cada instância)
- `iniciar(): Promise<void>`, `tentar(): Promise<void>` (zera a conta de quedas), `parar(): Promise<void>`

Regras: Python em `IVE_PYTHON` ou `<raiz>/.venv/Scripts/python.exe`. Caiu depois de pronto → religa uma vez; nova queda em menos de 60 s → `falhou`. 60 s de pé zeram a conta. Sem porta ou sem `/saude` em 90 s → `falhou`. `parar()` fecha o stdin, espera 5 s e só então mata. Saída do Python vai para `registro`, recomeçado a cada abertura do app.

- [x] **1. Testes que falham**, com processo de mentira: fica pronto e passa o crachá no ambiente e não nos argumentos; sem `.venv` → `falhou` com o caminho no motivo; cai uma vez → religa; cai duas em menos de 60 s → `falhou` e não tenta a terceira; `parar()` fecha o stdin e não religa; raiz com espaço e acento chega inteira
- [x] **2.** `npm test --prefix app` → falha
- [x] **3.** Implementar
- [x] **4.** `npm test --prefix app` → passa
- [x] **5.** Commits

### Tarefa 3: o endereço da tela

**Files:** Create `app/endereco.mjs`, `app/testes/endereco.test.mjs`

**Interfaces — Produces:**
- `ORIGEM = "ive-app://tela"`
- `destino(url: string, dist: string): { tipo: "api", rota } | { tipo: "casca", nome } | { tipo: "arquivo", caminho } | { tipo: "nada" }`. `/api/x?y` → rota `/x?y`; `/_app/nome` → casca; o resto é arquivo de `dist`, com `/` → `index.html`
- `navegacao(url: string): "fica" | "navegador" | "recusa"` (nossa origem fica; `https:` vai para o navegador; todo o resto é recusado)

- [x] **1. Testes que falham:** cada tipo; `?q=` preservado; pasta com espaço e acento; `/../.env`, `/..%5c.env`, `/%2e%2e/.env`, `/%` e `/C:/Windows` → `nada`; outra origem com o mesmo começo (`ive-app://tela.mau`) → recusa; `file:`, `javascript:`, `http:` → recusa
- [x] **2–4.** Falhar, implementar, passar. **5.** Commits

### Tarefa 4: a janela, a bandeja e a saída

**Files:** Create `app/principal.mjs`, `app/telas/abertura.html`, `app/icones/ive.ico`, `app/telas/abertura.js`, `app/atalho.ps1`; Modify `.gitignore` (`app/node_modules/`, `logs/*.log`), `README.md` (seção "O aplicativo")

**Interfaces — Consumes:** `Servidor`, `destino`, `navegacao`, `GET /sessoes`

- [x] **1.** `principal.mjs`:
  - um app só; a segunda abertura mostra a janela da primeira
  - a janela aparece já, em `/_app/abertura`, que pergunta `/_app/estado` e troca para `/` quando pronto; na falha mostra o motivo, "Tentar de novo" (`POST /_app/tentar`) e "Abrir o registro" (`POST /_app/registro`)
  - `/api` repassado com `net.fetch`; o servidor fora do ar vira `503 {"detail": "A IVE está voltando. Tente de novo em instantes."}`
  - 1280×800, mínimo 960×640, fundo `#050509`, sem menu; CSP só com a própria origem
  - fechar esconde; na primeira vez, aviso na bandeja; bandeja com "Abrir a IVE" e "Sair"
  - sair com sessão `rodando` ou `esperando_voce` pergunta antes; desligar o Windows nunca é barrado
- [x] **2.** `atalho.ps1` cria "IVE" na área de trabalho, apontando para o Electron do projeto
- [x] **3.** README e `.gitignore`
- [x] **4.** Commits

### Tarefa 5: conferir de verdade

- [x] `python -m pytest -q`, `npm test --prefix app`, `npm test --prefix ui` → tudo passa
- [x] No app real, por script: abre e mostra a interface; `/saude` sem crachá dá 401; a sessão recebe eventos pelo repasse; envio de arquivo; pedido de mais de 5 minutos não é cortado; abrir duas vezes; fechar e reabrir mantém a conversa; matar o Python uma e duas vezes; matar o Electron não deixa Python órfão
- [x] Revisão da branch, PR com a lista do que foi conferido e do que não foi
