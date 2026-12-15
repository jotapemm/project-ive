# A entrada da IVE: marca, ondas, saudação e a caixa

Aprovado pelo dono em 15/12/2026, sobre a maquete clicável. Este texto é o
que foi combinado, e a divisão do trabalho no fim.

## Por quê

A IVE se parece demais com o Claude, e vai ser vendida pela iPEX. Ela precisa
de cara própria desde o primeiro segundo, sem perder a estrutura (barra
lateral, conversa, caixa embaixo), que continua inspirada no Claude Code.

## O que muda

**Marca.** "ive" minúsculo, desenhado em SVG, com o pingo do "i" na cor de
destaque e pulsando devagar. O topo do pingo fica na MESMA linha do topo do
"v" (como no "iPEX"), e o "e" encosta mais no "v": o "v" é largo em cima e
fino embaixo, então a mesma distância medida parece maior do lado do "e".

**Entrada.** Sai a abertura de ~4 s. O conteúdo desliza para cima, em
cascata curta, e uma crista de onda sobe pelo fundo junto. Quem pede menos
movimento no sistema vê tudo parado no lugar.

**Ondas.** Fundo de caracteres que clareiam e escurecem em ondas. São
números e sinais de planilha, com alguns `& $ # @` no meio, e não letras
aleatórias. Seguem a cor escolhida em Personalizar, acalmam atrás do texto,
soltam um anel quando se digita, e somem quando a conversa começa: tela de
trabalho é quieta.

**Saudação.** Uma por conversa nova, com o nome da pessoa:
bom dia/boa tarde/boa noite · por onde a gente começa · o que manda para
hoje · bom te ver · pode mandar. Sem piada de planilha nem de pepino.

**Nome.** Até a conta iPEX existir, a IVE pergunta o nome uma vez e guarda
neste navegador. O canto de baixo da barra mostra o nome e deixa trocar.

**A caixa.**
- "+" que gira e abre: anexar arquivo, anexar pasta, comandos, modo.
- O modo escolhido fica escrito ao lado do "+": Acompanhar ou Passo a passo.
  O cartão do plano passa a ter "Aprovar" e "Recusar", no modo escolhido.
- A seta da direita escolhe o modelo: os instalados no Ollama e o Claude.
  Trocar de modelo começa uma conversa nova, como já era.
- `/` abre os comandos: `/arquivos`, `/ler`, `/cnpj` rodam na hora, sem
  modelo; `/novo` e `/voz`.

## O que fica de fora

- **Modo que aprova tudo sozinho.** Em 15/12 o modelo local tentou marcar
  como conferido um cliente sem e-mail; só o contrato do plano segurou.
- **Login.** A escolha foi a conta iPEX na internet. É um projeto próprio
  (servidor, recuperação de senha, LGPD), com desenho próprio. Nada aqui
  finge um login que não existe.

## Caminhos considerados

1. Trocar só cores e fonte: barato, mas a semelhança está na entrada, na
   estrela e no `>.`, não na cor.
2. **Escolhido:** refazer a entrada e a caixa, mantendo a estrutura.
3. Refazer a tela inteira: joga fora a estrutura de que o dono gosta.

## Tarefas

Cada tarefa é dona dos seus arquivos. Ninguém commita: quem commita é o dono.

| # | Quem | Arquivos | Entrega |
|---|------|----------|---------|
| 1 | agente | `ui/src/Ondas.tsx`, `ui/src/mar.ts`, `ui/src/ondas.css` | `<Ondas ativa />`, `soltarOnda(x, y)`, `subirMare()` |
| 2 | agente | `ive/motores/`, `ive/loop.py`, `ive/sessao.py`, `ive/servidor.py`, `tests/` | `modelos` no `/saude`; `modelo` em `/sessoes` e `/executar` |
| 3 | principal | `ui/src/Marca.tsx`, `marca.css`, `Recepcao.tsx`, `frases.ts`, `pessoa.ts`, `favicon.svg` | marca, saudação, nome |
| 4 | principal | `ui/src/Caixa.tsx`, `Menu.tsx`, `Direto.tsx`, `caixa.css`, `comandos.ts`, `anexos.ts`, `Plano.tsx`, `api.ts` | a caixa nova |
| 5 | principal | `ui/src/App.tsx`, `estilo.css`, `README.md` | montagem e entrada |
| 6 | revisor novo | leitura | revisão do conjunto |

### Contratos entre as tarefas

- `[data-calma]` no elemento = a onda acalma em volta dele.
- `/saude` → `modelos: {motor, modelo, pronto, motivo}[]`.
- `POST /sessoes` e `POST /executar` aceitam `modelo: string | null`. Modelo
  local que não está instalado → 503 com explicação.

### Atenção especial da revisão

- Ollama desligado: a lista de modelos não pode derrubar nem travar o `/saude`.
- Fundo claro e escuro: o texto nunca perde contraste por causa da onda.
- Pasta com nomes repetidos em subpastas: um arquivo não apaga o outro.
- Trocar o modo com um plano esperando resposta: vale o modo da hora do clique.
  Com o plano já aprovado, a troca vale da próxima escrita em diante.
- Teclado: menus abrem, andam e fecham (Esc) sem mouse, e o foco volta.
