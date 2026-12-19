# App de Windows, etapa 2: a cara nova — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a IVE com a identidade da iPEX, rosto com expressões, feminina, e a conversa por voz dentro da mesma sessão do texto.

**Architecture:** o rosto é conta pura (`cara.ts`: expressão + olhar + tempo → formas) e um componente que só desenha (`Rosto.tsx`). Quem decide a expressão é uma função com prioridades (`expressao.ts`). `App.tsx` continua dono da sessão; a tela de voz deixa de chamar `/executar` e passa a usar o mesmo `enviar` da caixa.

**Tech Stack:** React 19, Vite 6, `node --test`, FastAPI, Kokoro. Fontes Archivo e JetBrains Mono por pacote do npm (OFL), servidas de dentro do app.

**Spec:** [2026-12-18-app-windows-design.md](../specs/2026-12-18-app-windows-design.md), seções "O rosto", "O visual" e "A voz entra na conversa". Geometria e valores das expressões: o [esboço](../specs/2026-12-18-app-windows-esboco.html).

## Global Constraints

- Fundo `#050509`, painéis `#0b0b12`, texto `#f2f2f7`, secundário `#a3a3b3`, bordas `#2c2c3b`, roxo `#8257f5`, e `#a08cff` quando vira texto.
- O roxo é a única cor da marca. Verde, amarelo e vermelho só como quadradinho de situação, com o nome ao lado.
- Rosto roxo quer dizer uma coisa só: a IVE espera pela pessoa.
- "Sim" falado não aprova nada. Aprovação é clique ou tecla.
- Com "reduzir movimento", só a expressão troca. Escondida ou cochilando, a animação para.
- Cor nunca vai sozinha: todo estado tem texto.
- A versão de navegador e o `?q=` da landing continuam funcionando.

## O que fica para depois

- "Piscadinha" existe no rosto, mas só é usada na etapa 4, que traz o evento `lembrou`. "Focada" usa o evento `ferramenta`, que entrou aqui na forma mais simples (nome, começou ou terminou).
- Separar a sessão do `App.tsx` fica para a etapa 3, quando a ilha precisar dela.

## Review Focus

1. Entrar na voz no meio de uma conversa, pedir algo que escreve e aprovar dali: o plano aparece na tela de voz e vale para a sessão.
2. Escrever o motivo da recusa na tela de voz: a barra de espaço escreve espaço, e não abre o microfone.
3. Quem tinha escolhido um fundo claro em Personalizar: abre no escuro, com texto legível.
4. `.env` antigo com `IVE_VOZ_PIPER=pt_BR-faber-medium`: a voz padrão é a feminina mesmo assim, se estiver instalada.
5. Erro seguido de mensagem nova: o rosto preocupado sai de cena.

---

### Tarefa 1: ela fala como ela (Python)

**Files:** Modify `ive/fala.py`, `ive/config.py`, `ive/servidor.py`, `ive/aprovacao.py`, `ive/seguranca.py`, `requirements.txt`, `.env.example`; Create `tests/test_fala.py`

**Interfaces — Produces:** `fala.padrao() -> str`; `/saude.fala_padrao` vem dela

- [x] Testes: feminina instalada ganha de `VOZ_PIPER`; sem feminina vale `VOZ_PIPER`; sem o pacote `kokoro_onnx`, a feminina não aparece em `disponiveis()`; o prompt diz "Você é a IVE" e "no feminino", e não "o IVE"
- [x] Falhar, implementar, passar, commits

### Tarefa 2: o rosto

**Files:** Create `ui/src/cara.ts`, `ui/src/Rosto.tsx`, `ui/src/expressao.ts`, `ui/testes/cara.test.ts`, `ui/testes/expressao.test.ts`

**Interfaces — Produces:**
- `cara.ts`: `type Expressao`, `EXPRESSOES: Record<Expressao, {nome, vida, p}>`, `noLimite({yaw, pitch})`, `formas(pose, abre, nasce) -> Formas`, `olharPara(x, y)`
- `expressao.ts`: `expressaoDe(momento: Momento): Expressao`
- `<Rosto expressao tamanho volume? segue? nasce? />`

- [x] Testes: em todas as expressões e olhares, os olhos ficam dentro do círculo; só "tuavez" e "seria" são roxas; prioridade ouvindo > vez da pessoa > problema > resto; cada linha da tabela do desenho
- [x] Falhar, implementar, passar, commits

### Tarefa 3: a identidade

**Files:** Modify `ui/src/estilo.css`, `caixa.css`, `entrada.css`, `marca.css`, `ondas.css`, `mar.ts`, `main.tsx`, `App.tsx`, `Plano.tsx`, `Recepcao.tsx`, `ui/index.html`, `ui/public/favicon.svg`; Delete `ui/src/tema.ts`, `ui/testes/tema.test.ts`; Create `ui/testes/cores.test.ts`

- [x] Teste: os pares de texto e fundo do `:root` passam de 4,5:1
- [x] Sai a escolha de cor, "Projetar" e "Desenvolver"; entra a conversa atual na lista; o rosto na chegada (nasce do pingo, uma vez por abertura) e acima da caixa durante a conversa, com o estado por extenso e o tempo correndo
- [x] Commits

### Tarefa 4: a voz na conversa

**Files:** Modify `ui/src/ModoVoz.tsx`, `App.tsx`, `api.ts`, `voz.ts`, `microfone.ts`, `frases.ts`; Delete `ui/src/Esfera.tsx`; Create `ui/testes/voz.test.ts`

- [x] Testes: o primeiro pedaço de fala é curto; pedaços não perdem palavra
- [x] A fala entra por `enviar`; plano e pergunta aparecem na tela de voz com os mesmos cartões; resposta e aviso de plano são falados; gravar cala a fala dela
- [x] Commits

### Tarefa 5: conferir

- [x] `pytest`, `npm test` em `ui` e `app`, `npm run build`
- [x] No navegador e no app, com modelo de mentira: chegada, conversa, plano (roxa), fora do plano, erro, voz com microfone de mentira, 960×640 e tela grande, teclado, reduzir movimento, processador com o rosto parado e pensando
- [x] Revisão, README, PR
