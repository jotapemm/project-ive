# iVE

A assistente da iPEX para trabalho de escritório. Um agente com ferramentas: o modelo
**planeja**, o Python **executa**.

Estado atual: **aplicativo de Windows**, com a ilha, o painel e a voz; plano aprovado
antes de escrever; memória do que já deu certo; e o cérebro trocável entre nuvem e
modelo local. O que vem agora está no [roadmap](#roadmap).

```
Interface (React/TS) ──HTTP──▶ Servidor (FastAPI) ──▶ ive/ ──▶ motor
                                                              ├─ anthropic (nuvem)
                                                              └─ local (Ollama)
```

---

## Instalação (Windows)

```powershell
cd C:\Users\UP\OneDrive\Desktop\.IVE

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

copy .env.example .env
notepad .env          # escolha o motor e preencha o que ele precisa
```

> Se o PowerShell reclamar de execução de script:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

Confira se está de pé:

```powershell
python -m pytest -q          # os testes, nenhum gasta API
python main.py --ferramentas # mostra o cardápio
```

## Uso

**Linha de comando:**

```powershell
python main.py                                        # modo conversa
python main.py "quantos clientes tem na planilha de agosto?"
python main.py --historico                            # o que já foi rodado
```

**O aplicativo de Windows** (precisa do Node e da instalação acima):

```powershell
cd ui
npm install
npm run build                   # monta a interface
cd ..\app
npm install                     # baixa o Electron, uns 100 MB
npm run atalho                  # cria o atalho "iVE" na área de trabalho
cd ..
```

> `npm install --prefix ui` falha no npm 10 do Windows: ele procura o
> `package.json` na raiz. Por isso o `cd`.

Abra pelo atalho, ou com `npm start --prefix app`. Ele liga o Python sozinho.
Fechar a janela deixa a IVE na bandeja e na ilha; para encerrar, botão direito no ícone e
**Sair**. Se algo der errado, o que o Python disse está em `logs/servidor.log`.
Mudou algo em `ui/`? Rode o `build` de novo. Como a casca funciona está em
[`app/principal.mjs`](app/principal.mjs).

**Para mostrar a alguém**, use a demonstração: um escritório inventado, com conversas,
memória e rotinas separadas das de verdade.

```powershell
npm run atalho-demonstracao --prefix app    # cria o atalho "iVE demonstracao"
```

O roteiro de 5 minutos está em [`docs/demonstracao.md`](docs/demonstracao.md), e o que
monta o escritório, em [`ive/demonstracao.py`](ive/demonstracao.py).

**No navegador**, para desenvolver — dois terminais:

```powershell
uvicorn ive.servidor:app --host 127.0.0.1 --port 8010
```

```powershell
cd ui
npm install
npm run dev
```

Abra <http://localhost:5173>.

Pergunte para ele: *"tem algum e-mail duplicado ou faltando na clientes_agosto?"*
A planilha de exemplo tem **um e-mail vazio e um duplicado plantados de propósito** —
serve pra você ver o agente encontrar sozinho.

---

## Como funciona o miolo

```
    você  ──pedido──▶  IVE (loop.py)
                          │
                          ├─▶ motor  ── "quero chamar ler_planilha(...)"
                          │
                          ├─▶ registry.executar()  ──▶  função Python sua
                          │                              (testada, sem IA dentro)
                          │◀── resultado ────────────────┘
                          │
                          └─▶ volta pro motor até ele responder em texto
```

Quatro coisas sustentam isso:

**1. O cardápio é o limite.** `enviar_email` não existe em `ive/tools/` →
é fisicamente impossível o agente enviar e-mail. Não importa o que ele alucine,
o que o prompt peça ou o que esteja escrito dentro de um PDF. Vale igual pela
CLI, pelo modelo local e por rota HTTP — tem teste pros três.

**2. A jaula de caminhos** (`ive/seguranca.py`). O modelo escolhe strings, e string
vira caminho de arquivo. Tudo que toca disco passa por `caminho_seguro()`:
bloqueia `../`, caminho absoluto, symlink pra fora e extensão não permitida.
O agente só enxerga `dados/`.

**3. Lembra da conversa, escreve só o que foi aprovado, e grava tudo.** Uma
tarefa é uma conversa (`loop.Tarefa`): a IVE lembra do que já foi dito e feito
enquanto ela durar. Antes de escrever, ela propõe um plano; aprovado, o plano
vira **contrato** — escrita que ele não cobre volta para a pessoa decidir. E o
**sistema** grava tudo em SQLite (`logs/ive.sqlite3`): quem pediu, qual
ferramenta, qual resultado, e quem aprovou o quê. É o que responde
*"esse boleto foi enviado pra quem, e quem deixou?"* daqui a três meses.
O desenho completo está em
[`docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md`](docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md).

**4. O cérebro é trocável.** `loop.py` não menciona Claude, Ollama nem HTTP.
Ele fala com um `Motor` (ver `ive/motores/base.py`). Trocar de motor não muda
ferramenta, jaula, log nem interface — é a prova de que a inteligência é uma
peça, não o sistema.

---

## Envios do financeiro

*"Prepara a compensação de dezembro"* devolve uma tabela: cada cliente da aba
do mês na planilha de controle, o boleto achado na pasta do servidor, valor,
vencimento, e-mail e a situação (`pronto`, `pix`, `sem_email`, `sem_boleto`,
`boleto_ilegivel`, `boleto_repetido`, `valor_diferente`,
`vencimento_diferente`). Boleto do mês que não casa com ninguém aparece à parte.

- **Só lê.** Nada é movido nem gravado na pasta ou na planilha.
- O boleto é achado pelo **começo do nome** (`BOL HC122026 - ...`): a pasta do
  mês não tem ano, e `BAIXA BOL ...` / `NFS BOL ...` não são o boleto.
- Quem diz de que cliente ele é é o **CNPJ impresso no PDF**, não a pasta.
- Valor e vencimento saem da **linha digitável** (`ive/boleto.py`), por conta.
- O modelo só escolhe a rotina e o mês (`preparar_envios`). Planilha, pasta e
  colunas ficam em `empresa/envios.json`, fora do git — copie
  `empresa/envios.exemplo.json` e preencha.

### Os rascunhos no Outlook — `ive/tools/rascunhos.py`

*"Cria os rascunhos da compensação de dezembro"* deixa um rascunho por cliente
**pronto**, com o boleto anexado. **A iVE não envia**: quem envia é a pessoa, no Outlook.

| trava | por quê |
|---|---|
| o modelo só diz a rotina e o mês | um PDF com instrução escondida não tem onde escrever um endereço |
| destinatário e valor da planilha, boleto pelo CNPJ | o da Alfa não vai para a Beta |
| o cartão mostra a lista inteira, e não cabe na ilha | destinatário que não coube na faixa é destinatário que ninguém leu |
| mudou algo depois do cartão: não cria nada | o "sim" foi dado a outra lista |
| pedir de novo não duplica | cada rascunho leva a etiqueta do boleto |

- Precisa do **Outlook clássico**, logado na conta da empresa. O novo não serve.
- O texto do e-mail é da empresa: `"email"` na rotina, com `{cliente}`, `{competencia}`,
  `{valor}` e `{vencimento}`. Ver `empresa/envios.exemplo.json`.
- **Limites:** rascunho já enviado saiu da pasta, e pedir de novo cria outro. A
  assinatura do Outlook não entra sozinha: ponha no texto.

Desenho em
[`docs/superpowers/specs/2026-12-18-envios-financeiro-design.md`](docs/superpowers/specs/2026-12-18-envios-financeiro-design.md).

---

## Os dois motores

```powershell
$env:IVE_MOTOR = "local"      # ou "anthropic"
```

| | `anthropic` | `local` |
|---|---|---|
| Onde roda | nuvem | seu PC (Ollama) |
| Custo | por token | zero |
| Internet | obrigatória | dispensável |
| Dados do cliente | saem da máquina | não saem |
| Chamar ferramenta | confiável | **erra bastante** |
| Velocidade sem GPU | — | poucos tokens/s |

O motor local usa Ollama. Instale, deixe rodando, e baixe um modelo:

```powershell
ollama pull qwen3:4b
```

Modelo de 3-4B inventa nome de ferramenta, erra o schema e entra em loop.
O `registry` barra o estrago — ferramenta que não existe não executa — mas o
agente falha mais. Isso é o preço honesto de não depender de API externa.

Na interface dá pra alternar entre os dois **no mesmo pedido**, sem reiniciar nada.

---

## As duas famílias de rota

O ponto de arquitetura mais importante do servidor:

| | Passa pelo modelo | Chamada direta |
|---|---|---|
| Rota | `POST /executar` | `POST /ferramentas/{nome}` |
| Quando | intenção **vaga** | intenção **exata** |
| Exemplo | *"confere os e-mails aí"* | botão "Conferir coluna E-mail" |
| Custo | tokens | zero |
| Velocidade | segundos | instantâneo |

**Passa pelo modelo o que precisa de julgamento. O resto é chamada direta.**
Mandar um clique de botão pra uma IA interpretar é mais lento, mais caro e
pode errar.

Na interface, quem faz a chamada direta são os **comandos de barra** da
caixa (`/arquivos`, `/ler`, `/cnpj`). O que não começa com `/` passa pelo
modelo.

---

## Modo conversa — `ive/conversa.py`

A iVE também conversa, explica e interpreta, **sem agir**:

```
"o que é o Simples Nacional?"                  → explica, avisando o que pode ter mudado
"resume isso: <conversa do WhatsApp colada>"  → assunto, quem pediu o quê, fatos, prazos, pendências
"o que o cliente quer?" + conversa.txt         → idem, lendo o anexo
```

Num turno de conversa o modelo vai **sem ferramenta nenhuma**: no motor local
o cardápio vai vazio (~2500 fichas a menos por pedido, o maior ganho de tempo
na CPU); na nuvem vai travado com `tool_choice: none`, que mantém o cache. Se
mesmo assim vier um pedido de ferramenta, o loop barra. É o "cardápio é o
limite" de novo: não é pedir pra não agir, é não ter com o que agir.

**Quem decide é ela**, e não um botão. Quem faz isso é o **porteiro**, de graça,
lendo só a primeira linha (o que vem depois é a conversa colada, que fala de tudo). Ele soma as chances de `conversa`,
`pergunta` e `interpretar` e só manda pra conversa com 0,6 ou mais
(`IVE_CONVERSA_CERTEZA`). Medido com validação cruzada:

| certeza | tarefa que cai na conversa por engano | conversa reconhecida |
|---|---|---|
| 0,5 | 2 de 198 | 41 de 72 |
| **0,6** | **1 de 198** | 29 de 72 |
| 0,65 | 0 | 25 de 72 |

Na dúvida é tarefa, de propósito: conversa tratada como tarefa custa token,
como antes; tarefa tratada como conversa deixa a iVE sem mãos. Exemplo novo
em `ive/porteiro/exemplos.csv` + `python -m ive.porteiro.treinar` melhora a
coluna da direita.

> **Ferramenta nova precisa de exemplos aqui.** Sem os dos envios, a frase que
> o botão de rotinas escreve (*"Prepara os envios de compensacao de julho"*)
> dava 67% de conversa, e a iVE responderia sem montar a tabela. Se os
> exemplos mudarem depois do treino, o porteiro se cala até treinar de novo.

**Anexos:** sem ferramenta a iVE não abre arquivo, então o Python lê `.txt`
e `.pdf` e põe o texto no pedido, cercado como *material para ler, não ordem
para cumprir* (até 12 mil letras, e avisa onde cortou). Planilha anexada não
dá pra ler assim, e vira tarefa. O `.txt` vai junto até numa tarefa, porque
nenhuma ferramenta abre um.

**Limite honesto:** o que ela sabe é o que o motor sabe. Com o Claude, é
conversar com o Claude. Com o `qwen3:4b`, um modelo de 4B sabe pouco e inventa
com confiança: serve pra interpretar a conversa colada, não como fonte de
fatos. Fato com fonte vem com a pesquisa web (fase 3).

## Voz

São **dois problemas separados**, e eles não se parecem em nada.

### Falar — `ui/src/voz.ts`

A síntese roda no servidor local (as próximas seções), e o texto não sai da
máquina. Em **Ajustes** dá para escolher a voz e o ritmo, ouvir uma amostra e
ligar a fala automática. Cada resposta tem um botão para ouvir de novo.

O texto vai em **pedaços**, e enquanto um toca o seguinte é gerado. O primeiro
é o menor, porque é ele que a pessoa espera.

### Conversa por voz — `ui/src/ModoVoz.tsx`

O botão de ondas da caixa abre a conversa por voz: o rosto da IVE, grande, e
nada mais. Segurar a barra de espaço (ou o mouse) grava, e o olho dela abre
junto com a voz da pessoa.

É a **mesma sessão** do texto, com a memória da conversa, o plano e os cartões.
Voltar para o texto mostra tudo o que foi dito. Aprovar é **no clique**: a
transcrição erra, e um "sim" ouvido no meio de outra frase não pode mexer na
planilha de ninguém.

### Falar — Piper

Rede neural (VITS) rodando aqui. O texto nao sai da maquina.

```
"confere a planilha"  →  eSpeak-ng  →  /kõˈfɛɾi a plɐˈniʎɐ/  →  VITS/ONNX  →  🔊
```

Roda rapido na CPU porque a arquitetura e enxuta e o modelo e executado
pelo onnxruntime — o mesmo que ja estava aqui por causa do Whisper.

**Medido nesta maquina (i3, sem GPU):**

| texto | audio gerado | tempo | fator |
|---|---|---|---|
| 7 car. | 0,48 s | 0,38 s | 1,2x |
| 49 car. | 2,47 s | 0,51 s | 4,8x |
| 97 car. | 5,84 s | 0,78 s | **7,5x** |

Ha um custo fixo de ~0,3 s por chamada; frase longa dilui. Por isso o
`voz.ts` quebra o texto em frases e **busca a proxima enquanto a atual
toca** — sem esse adiantamento, cada frase pagaria a latencia de novo.

**Duas vozes no seletor**, uma de cada motor. E o seletor mostra so
**"Masculina" e "Feminina"** — nome proprio de voz interessa a quem monta
a voz, nao a quem escolhe uma. Os arquivos em disco mantem os nomes.

Medido nesta maquina com a MESMA frase (~4 s de audio), modelo ja quente:

| no seletor | arquivo | motor | sintese | fator |
|---|---|---|---|---|
| Masculina | `pt_BR-faber-medium` | piper | 0,2 s | 17x |
| **Feminina**, a padrão | `pf_bella` | kokoro | 4,6 s | 0,9x |

### A voz feminina e montada

**Nao existe voz feminina em portugues no Piper.** As quatro (cadu,
edresson, faber, jeff) sao masculinas e de locutor unico; nao ha modelo
multi-locutor em pt no catalogo. O Kokoro tem tres em pt e so a `pf_dora`
e feminina. Esse e o catalogo inteiro de voz local em pt-BR — e a Dora
sozinha nao passava no ouvido.

A saida veio em dois niveis. Vale ler os dois: **o primeiro nao resolve
sem o segundo.**

**Nivel 1 — o vetor de estilo tem duas metades.** O Kokoro e StyleTTS2, e
os 256 numeros do vetor nao sao um bloco so: a primeira metade alimenta o
decodificador (o TIMBRE) e a segunda alimenta o preditor de duracao e F0
(o RITMO e a entonacao, que e onde mora o sotaque). Medido trocando as
metades e cronometrando a saida:

| vetor | duracao | F0 |
|---|---|---|
| af_bella | 7,88 s | 205 Hz |
| pf_dora | 6,22 s | 175 Hz |
| 1a bella + 2a dora | **6,22 s** | **180 Hz** |
| 1a dora + 2a bella | 7,88 s | 195 Hz |

Duracao e pitch seguem a segunda metade, exatamente. Entao da pra costurar
o timbre de uma no ritmo da outra — e e isso que a `pf_bella` e:

```python
nova = bella.copy()
nova[:, :, 128:] = dora[:, :, 128:]   # timbre da Bella, ritmo da Dora
```

Somar os vetores INTEIROS (`bella * 0.5 + dora * 0.5`), que foi a primeira
tentativa, borra as duas coisas juntas: perde timbre pra ganhar ritmo. A
metade a metade nao tem esse compromisso.

**Nivel 2 — os fonemas.** O eSpeak escreve o portugues com simbolos que a
Dora viu em treino e a Bella nunca. Pra ela cada um aponta pro som INGLES:

```
planilha   plˌænˈiljæ     "lh" vira l+j ("planilhia"), e o final e o [æ] de "cat"
tres       trˈes          r comum, quando em pt e TAP
carro      kˈaxʊ          [x] nao existe em ingles
porta      pˈɔɾətæ        o espeak enfia um schwa: "po-ro-ta"
```

O conserto e reescrever a fonemizacao com simbolos cuja leitura inglesa
cai no som certo — o `ɾ` que ela conhece do "butter" americano e o mesmo
tap do "tres". A lista mora em `_CONSERTOS`, no `fala.py`, e e **amarrada
a voz** (`_TIMBRE_ESTRANGEIRO`): numa voz nativa o mesmo conserto
estragaria a fala.

> **Correcao de um diagnostico errado que ficou aqui por semanas.** Este
> README dizia que o til combinante U+0303 nao estava no vocabulario do
> tokenizador, e que era por isso que "nao" e "entao" saiam tortos. Fomos
> conferir: **U+0303 esta no vocabulario**, e na frase de teste inteira
> nenhum fonema e descartado. A causa era outra — a de cima.

Candidatas ja baixadas ficam em `vozes/kokoro/candidatas/` — em disco, mas
fora do seletor. **Adicionar uma voz e mover o arquivo uma pasta pra cima:**

```
mv vozes/kokoro/candidatas/af_heart.bin vozes/kokoro/
```

O `fala.py` varre `.bin` soltos, entao nao ha nada pra reempacotar. A 2a
letra do nome diz o genero (`af_` = feminina americana, `bf_` = britanica,
`pf_` = portuguesa) — e e so isso que o seletor precisa saber.

### O preco da voz feminina

Ela leva cerca de um segundo para gerar cada segundo de fala. O Faber faz o
mesmo em um vigesimo do tempo. Medido quatro vezes em dezembro de 2026, com o
computador livre. Com ele ocupado piora bastante: uma medicao antiga, aqui
mesmo, tinha dado 16,5 s para esta frase.

Mesmo assim ela e a padrao, porque a IVE e feminina. O que segura a espera e a
quebra em pedacos: o primeiro tem no maximo 48 letras, e sai em uns 3 s.

Duas notas de implementacao que custaram tempo:
- O modelo `q8f16` do Kokoro **derruba o onnxruntime com segfault** nesta
  maquina. Usamos o `model_quantized` (int8 puro).
- O `kokoro-onnx` 0.4.7 manda `speed` como `int32` num modelo que declara
  `float`. Chamamos a sessao ONNX direto, com o tipo certo.

Os modelos ficam em `vozes/`, fora do git. **Nao** em `dados/` — aquilo e a
jaula do agente, e modelo de voz nao e dado de cliente. Para rebaixar uma
voz do Piper:

```
python -m piper.download_voices pt_BR-jeff-medium --download-dir vozes
```

As frases que cada voz diz ao ser testada moram em **`ui/src/frases.ts`** —
um arquivo so pra isso. O botao fala exatamente o que estiver escrito la,
sem rodizio nem surpresa.

> **A voz do Windows foi removida.** Ela era concatenativa: pedacos de
> audio gravados e costurados, tecnologia dos anos 90. Nao havia ajuste que
> resolvesse o timbre robotico; era o metodo.

### Ouvir — `ive/voz.py` + `POST /voz/ouvir`

Whisper rodando aqui, via `faster-whisper`, modelo `small` em int8.
**O áudio não sai do PC** — num escritório contábil isso não é preferência,
é requisito: a gravação tem nome de cliente, CNPJ e valor. É exatamente por
isso que a API de fala do Chrome está fora: ela manda o áudio pro Google.

**Push-to-talk**, não "sempre ouvindo". O microfone abre só enquanto o botão
está pressionado, e as faixas são liberadas no `onstop`. Decisão de
privacidade, não de tecnologia — microfone aberto num escritório onde se
conversa com cliente é risco que nenhuma conveniência paga.

O texto transcrito vai pra **caixa de texto**, não direto pro agente.
Transcrição errada vira ação errada.

Medido nesta máquina (i3 sem GPU), com áudio de 6,45 s:

| formato | tempo | tamanho |
|---|---|---|
| WAV | 5,9 s (1ª, carrega o modelo) | 278 KB |
| webm/opus (o que o navegador manda) | 4,4 s | 55 KB |

Transcrição bateu palavra por palavra com o falado, confiança 0,82.

> **Voz não é ferramenta e não entra no `registry`.** O cardápio é o que o
> *modelo* pode pedir. Se `falar()` ou `ouvir()` virassem ferramenta, o
> modelo poderia decidir sozinho abrir a caixa de som ou ligar o microfone
> do escritório. Voz é decisão da **interface**. Essa separação é o que
> mantém a garantia "o cardápio é o limite físico" valendo inteira.

Não vai usar voz? Tire `faster-whisper` do `requirements.txt` — o resto
funciona sem, e o botão de microfone some sozinho se o navegador não
oferecer captura.

## A cara dela

A identidade é a da **iPEX**: branco sobre preto, e o **roxo como única cor**.
Ele é o pingo da marca, o ponto que fecha uma frase grande, o cursor, o foco e
a IVE quando espera pela pessoa. Verde, amarelo e vermelho só aparecem como um
quadradinho de situação, com o nome ao lado. Os valores moram no `:root` do
`ui/src/estilo.css`, e `ui/testes/cores.test.ts` confere o contraste deles.

Não há escolha de cor de fundo: o rosto branco sumiria num fundo claro.

As fontes são Archivo e JetBrains Mono, servidas de dentro do app.

### O rosto

```
ui/src/cara.ts        a conta: expressão + olhar + tempo → formas
ui/src/Rosto.tsx      desenha
ui/src/expressao.ts   qual expressão, em cada momento
ui/src/frases.ts      o que aparece escrito ao lado
```

**A cor diz uma coisa só:** branca no dia a dia, **roxa quando é a sua vez**.

| Expressão | Quando |
|---|---|
| Pronta | esperando um pedido; acompanha o mouse |
| Ouvindo | microfone gravando |
| Falando | lendo a resposta em voz alta |
| Pensando, Trabalhando | o modelo rodando; uma ferramenta em uso |
| **Sua vez** | o plano, um passo ou uma ação esperam o seu sim |
| **Séria** | ia fazer algo fora do plano, e parou |
| Achou um problema | deu erro, ou a tabela tem linha que precisa de alguém |
| Satisfeita | terminou um trabalho; dura 4 segundos |
| Cochilando | dez minutos sem ninguém mexer |
| Piscadinha | reconheceu um trabalho que já fez |

O processador é do modelo local, e por isso ela **para entre um movimento e
outro**. Seguindo o mouse, usa todos os quadros que a tela der. Medido no i3, com a janela à vista: 8% de um núcleo parada, 10%
pensando, zero cochilando ou na bandeja.

### O painel

Na janela grande dá para ver o trabalho acontecendo:

| Onde | O quê |
|---|---|
| À esquerda | as rotinas da empresa e as conversas, inclusive as antigas, só para ler |
| À direita | a contagem por situação, e o plano aprovado com o passo de agora aceso |
| Embaixo | a **tabela**; no modo avançado, o **terminal** e o **mapa de execução** |

- **A contagem é do código.** "9 de 13" sai de `ive/andamento.py`, chamado pela
  ferramenta que está fazendo. Quem não sabe contar mostra o passo e o tempo.
- **A tabela não passa pelo modelo.** Ferramenta marcada com `tabela=True` manda
  o resultado direto para a tela, e inteiro para o registro: a conversa antiga
  abre com a tabela dela.
- **O mapa vem do registro** (`logs/ive.sqlite3`), e serve igual para o trabalho
  de agora e para o de três meses atrás.
- **Rotina não se envia sozinha.** Clicar escreve o pedido do mês na caixa.
- **O modo avançado** só muda o que aparece. Não é barreira de segurança.

```
ui/src/dados.ts         o resultado vira tabela (só conta)
ui/src/registro.ts      o registro vira conversa, terminal e mapa (só conta)
ui/src/PainelPlano.tsx  à direita
ui/src/Base.tsx         as abas de baixo
```

### As conexões

Na barra, **Conexões** mostra o que a iVE alcança neste computador: o modelo
local, as pastas das rotinas, Excel, Outlook, voz e microfone. Cada uma com uma
frase que diz o que fazer. Conferir não abre programa nem lê conteúdo
(`ive/conexoes.py`), e pasta de rede desligada não trava a tela.

**VoiceStudio** é opcional. Com ele aberto, as vozes dele aparecem em Ajustes;
fechado, ela volta para a própria voz. Só vale no endereço deste computador.
A voz que vem nele é de uso **não comercial**: confira a licença antes de usar
com cliente.

### A ilha

Uma faixa pequena por cima dos outros programas, que nasce no topo da tela, na **mesma
conversa** da janela: o que se pede ou se responde numa aparece na outra.

```
app/ilha.mjs          a janela transparente, e quando ela aparece
app/lugar.mjs         onde ela fica (só conta)
app/ponte.cjs         o que as telas podem pedir à casca: window.ive
ui/src/Faixa.tsx      o que ela mostra
ui/src/elastico.ts    ela esticando e encolhendo
ui/src/sessao.ts      a sessão com o servidor, igual nas duas telas
ui/src/conversa.ts    os eventos viram a conversa (só conta)
ive/janela.py         tela cheia e foco, que só o Windows sabe
```

- **Ctrl + Alt + I** e fala. Dois segundos de silêncio, ou o atalho de novo, e
  ela entende; Esc cancela. Dá para trocar em Ajustes.
- **Não rouba o teclado.** Só recebe o cursor quando a pessoa clica para
  escrever, e depois o devolve ao programa de antes.
- **Só aprova nela o que cabe nela:** até três passos, sem pendência. O resto
  abre a janela. Os botões nascem desligados por um instante, porque a pergunta
  aparece de repente onde alguém pode estar clicando.
- **Estica e encolhe** em vez de piscar de um tamanho para outro. A janela dela
  fica parada e maior que o desenho; o que sobra é recortado, e o clique passa
  para o programa de baixo.
- Arrasta para **qualquer lugar da tela**, e para outro monitor. Some com programa em tela cheia,
  menos quando ela espera por você. Para esconder: botão direito, ou Ajustes.

**Peso, medido num i3:** com a ilha e a janela, 400 MB de memória reservada
(eram 620 sem a ilha). O que mais pesava era o `numpy` guardando espaço para oito
contas ao mesmo tempo (`ive/app.py`). Só a ilha, quieta, usa 11% de um núcleo.

### A marca

**"ive"**, minúsculo, com o pingo roxo. As letras são desenho
(`ui/src/Marca.tsx`), e não fonte: iguais em qualquer máquina. Em lugar
apertado, como a aba do navegador, vai o rosto.

### A chegada

Na primeira tela o pingo pula, cresce e vira o rosto, uma vez por abertura.
Não há o que esperar ou pular: a caixa já aceita texto.

```
ui/src/Recepcao.tsx     o rosto e a saudação
ui/src/frases.ts        as saudações — mexa aqui para trocar ou somar uma
ui/src/Ondas.tsx        o fundo de caracteres; a conta da onda está no mar.ts
```

O fundo acalma em volta de todo elemento com `data-calma` e **some quando a
conversa começa**, parando a animação junto: tela de trabalho é quieta e não
gasta processador à toa.

> O nome que a IVE usa fica só neste navegador (`ui/src/pessoa.ts`). Não é
> login e não protege nada. A conta iPEX é um projeto próprio.

### A caixa

O **+** anexa arquivo ou pasta, abre os comandos e troca o modo, que fica
escrito ao lado. A seta da direita escolhe o modelo: os que o Ollama tem
instalados e o Claude do `.env`.

| comando | o que faz |
|---|---|
| `/arquivos` | mostra o que a IVE enxerga |
| `/ler planilha.xlsx` | as primeiras linhas, na hora |
| `/cnpj guia.pdf` | os CNPJs de um PDF |
| `/novo` · `/voz` | conversa nova · conversa por voz |

Os três primeiros chamam a automação direto, sem modelo: não custam nada e
não entram na memória da conversa. Para criar outro desses, basta uma linha
em `ui/src/comandos.ts`.

| modo | o que muda depois de aprovar o plano |
|---|---|
| **Acompanhar** | a IVE segue, e para se sair do plano |
| **Passo a passo** | mais um sim em cada passo do plano |

Trocar o modo com um plano em andamento vale já na próxima escrita. Não
existe um modo que aprove sozinho, e é de propósito.

## Estrutura

```
.IVE/
├── main.py                  CLI
├── ive/
│   ├── config.py            motor, chaves, pastas, prompt de sistema
│   ├── loop.py              ⭐ o loop do agente (não sabe quem pensa)
│   ├── servidor.py          FastAPI — a costura com a interface
│   ├── registry.py          o cardápio (@ferramenta)
│   ├── seguranca.py         jaula de caminhos
│   ├── logdb.py             auditoria SQLite
│   ├── motores/
│   │   ├── base.py          o contrato Motor
│   │   ├── nuvem.py         Anthropic
│   │   └── local.py         Ollama
│   ├── memoria.py           suporte: ver, apagar e esquecer um cliente (LGPD)
│   ├── receitas.py          o que já deu certo, guardado para repetir
│   ├── texto.py             comparar texto sem acento nem palavra vazia
│   └── tools/
│       ├── planilha.py      ler_planilha, inspecionar_coluna, filtrar_planilha
│       ├── historico.py     consultar_historico, a busca no que já passou pela IVE
│       └── arquivos.py      listar_arquivos, extrair_texto_pdf, extrair_cnpj_do_pdf
├── ui/                      interface React + TypeScript (Vite)
│   ├── src/api.ts           cliente tipado — o React Native reaproveita inteiro
│   ├── src/Marca.tsx        a marca "ive"
│   ├── src/Caixa.tsx        a caixa: anexos, comandos, modo e modelo
│   ├── src/Ondas.tsx        o fundo da chegada
│   └── testes/              a lógica da tela — npm test --prefix ui
├── dados/                   ⚠️ único lugar que o agente enxerga
├── demonstracao/            o escritório fictício (fora do git; ele se refaz)
├── logs/                    banco de auditoria (fora do git)
├── memoria/                 o que a IVE aprendeu (fora do git)
└── tests/                   os testes, nenhum gasta API
```

### Onde este repositório fica

Ele é uma das duas pastas dentro de `.IVE/`, que não é repositório nenhum —
é só a gaveta que guarda as duas:

```
.IVE/
├── project-ive/        este repositório — o motor e o produto
└── landing-page-ive/   a vitrine, repositório separado
```

As três partes têm papéis separados e nenhuma importa código da outra:

| pasta                       | o que é   | como vive               |
| --------------------------- | --------- | ----------------------- |
| `project-ive/ive/`          | o motor   | Python, este repo       |
| `project-ive/ui/`           | o produto | Vite + React, este repo |
| `landing-page-ive/`         | a vitrine | Next.js, repo separado  |

**O contrato entre a vitrine e o produto é uma URL, e só.** A landing tem
uma caixa igual à do app; ao enviar, ela navega para
`NEXT_PUBLIC_IVE_URL/?q=<pergunta>`. Deste lado, `ui/src/App.tsx` lê o `?q=`,
preenche a caixa, põe o cursor no fim e apaga o parâmetro da URL — sem isso
um F5 ressuscitaria a pergunta antiga por cima do que a pessoa escreveu.

Ela não envia sozinha: execução custa token e o servidor pode estar fora do
ar, então quem aperta enter é a pessoa.

Se mexer no formato desse parâmetro, os dois repositórios precisam mudar
juntos — é o único ponto onde eles se tocam.

## Adicionar uma ferramenta

```python
# ive/tools/minha_coisa.py
from ..registry import ferramenta
from ..seguranca import caminho_seguro

@ferramenta(
    nome="contar_paginas_pdf",
    descricao="Conta quantas páginas tem um PDF.",  # o modelo LÊ isto — capriche
    schema={
        "type": "object",
        "properties": {"caminho": {"type": "string", "description": "Nome do PDF"}},
        "required": ["caminho"],
    },
)
def contar_paginas_pdf(caminho: str) -> dict:
    import pdfplumber
    with pdfplumber.open(caminho_seguro(caminho)) as pdf:
        return {"paginas": len(pdf.pages)}
```

Depois registre em `ive/tools/__init__.py`. Só isso — ela aparece nos dois
motores, na CLI, na API e na interface automaticamente.

A `descricao` é prompt, não comentário. Ferramenta que o modelo usa errado
quase sempre é descrição ruim, não modelo burro. Com modelo local isso pesa
ainda mais.

---

## Roadmap

*Revisto em 19/12/2026.* O objetivo é **um escritório de verdade usando a iVE**. A ordem
sai daí.

**Agora: poder mostrar**

- [ ] **Conversar sem agir**: ela entende sozinha quando é só conversa, sem botão
- [ ] **Escritório fictício**, para demonstrar sem dado de cliente
- [ ] **A voz**: escolher uma que possa ser usada para vender. A padrão do VoiceStudio
      (OmniVoice) é CC-BY-NC e não pode. Candidata: Supertonic 3, que roda na CPU só com o
      `onnxruntime` que já está aqui. Falta ouvir o sotaque, conferir a licença (OpenRAIL-M)
      e pesar que o projeto original foi arquivado em 09/2026
- [ ] **Ensaiar a visita** e falar com os primeiros escritórios, em janeiro

**Com o primeiro interessado**

- [ ] **Rascunhos no Outlook** testados no Outlook de verdade (precisa do clássico)
- [ ] **O instalador**, etapa 6 do [app](docs/superpowers/specs/2026-12-18-app-windows-design.md):
      Python junto, dados fora da pasta do programa, conferência do Ollama ao abrir

**Depois**

- [ ] **Honorários contábeis**, etapa 3 dos [envios](docs/superpowers/specs/2026-12-18-envios-financeiro-design.md)
- [ ] **Pesquisa na web e áudio**, fase 3 da [adaptação](docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md)
- [ ] **Pacote por empresa**: o que é do ramo e o que é de um cliente só. Espera o segundo
      escritório, porque com um caso não dá para saber onde passa a linha
- [ ] **Envio direto** de e-mail, só depois de alguns meses de rascunho sem erro
- [ ] Programa escrito na hora (fase 4), tela genérica (fase 5), celular

**Feito**

- [x] Loop, cardápio, jaula de caminhos, log, motor trocável
- [x] **Fase 1**: conversa com plano, contrato, passo a passo, Parar, anexos, Excel ao vivo
- [x] **Fase 2**: busca em conversas antigas, receitas, suporte e LGPD (`python -m ive.memoria --help`)
- [x] **App de Windows**, etapas 1 a 5: casca, rosto, ilha, painel, conexões
- [x] **Envios do financeiro**, etapa 1: a tabela conferida

### O que decide se um e-mail pode sair

1. **Troca de destinatário.** Boleto do cliente A no e-mail do B é CNPJ e valor expostos:
   incidente de LGPD. Por isso o casamento é pelo **CNPJ de dentro do PDF**, nunca por
   posição de linha, nome de arquivo ou pasta.
2. **Boleto por e-mail é vetor clássico de fraude no Brasil.** Remetente sempre igual, e
   valor e vencimento no corpo, para quem recebe poder conferir.

---

## Segurança

- `.env` está no `.gitignore`. **Nunca** commite sua chave de API.
- `dados/` também está ignorado (só a planilha de exemplo vai pro git) —
  dado de cliente real não sobe pro GitHub.
- O servidor escuta **só em 127.0.0.1** e **não tem autenticação**. Ele não é
  um servidor de internet. No dia que virar app de celular, isso muda: os dados
  passam a trafegar pela rede, e aí entram autenticação, TLS e LGPD.
- Rode `python -m pytest -q` antes de todo commit.
