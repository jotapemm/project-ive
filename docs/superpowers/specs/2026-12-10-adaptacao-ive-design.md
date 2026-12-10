# A IVE que se adapta — desenho

*10/12/2026 · projeto `project-ive` · marca: iPEX (antes iDEA.)*

## 1. Intenção

A IVE deixa de ser "o agente de um escritório contábil" e passa a ser **a
inteligência desenvolvida pela iPEX**, vendida a várias empresas. A
habilidade principal deixa de ser um cardápio de ações e passa a ser
**adaptação**: receber um pedido de trabalho de escritório que ninguém
programou, entender do que se trata, medir, planejar e executar — e, na
próxima vez, fazer igual ou melhor.

A promessa **não** é "faço qualquer coisa". É: *diante de qualquer pedido,
mesmo inédito, eu entendo do que se trata e estipulo um jeito de resolver;
executo quando está ao meu alcance, e digo com clareza quando não está.*
O sucesso de uma resposta se mede assim: no fim, ela entendeu o que foi
pedido.

A imagem que o dono do projeto usa é a roda do Mahoraga (Jujutsu Kaisen):
cada golpe sofrido gira a roda; no quarto giro, aquele golpe e qualquer
vertente dele não afetam mais. E a adaptação também é ofensiva — Mahoraga
desenvolve um jeito de tocar o Gojo, que era intocável. Na IVE:

- **defesa** = lembrar e melhorar procedimentos já vividos (a roda);
- **ataque** = inventar um jeito de executar o que parecia fora de alcance
  (combinar as mãos de um jeito novo, ou escrever um programa na hora).

O cardápio continua existindo, mas muda de papel: passa a ser só a camada
de **personalização e pedidos diretos de cada empresa**, e não o limite do
que a IVE sabe fazer.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos**

1. Entender pedidos inéditos usando o pedido, os arquivos anexados e
   pesquisa (web e arquivos da empresa).
2. Antes de executar, **medir**: dizer o tamanho da tarefa, o que vai
   tocar e o que **não** consegue fazer — e por quê.
3. Executar em dois modos escolhidos pelo usuário: **passo a passo** (aprova
   cada passo) ou **automático** (aprova o plano e acompanha).
4. **Aprender por empresa**: a próxima vez de uma tarefa já conhecida é
   mais rápida, mais barata e igual ou melhor.
5. Executar na tela quando fizer sentido (Excel ao vivo já provado; tela
   genérica numa fase posterior).

**Não-objetivos (agora)**

- Prometer execução de qualquer tarefa.
- Renome para iPEX e cardápios por empresa — são projetos separados,
  vêm depois deste (o cardápio por empresa reaproveita o conceito de
  "empresa" que este desenho cria).
- Centro de conhecimento compartilhado da iPEX na nuvem (futuro, depende de
  investimento). O desenho só precisa não impedir essa mudança.
- Treinar modelo de linguagem próprio.

**Anti-objetivos — falhou, mesmo que "funcione"**

- A IVE aprende o próprio erro com a mesma convicção do acerto.
- O que ela aprendeu com dados de uma empresa aparece em outra.
- No modo automático, um texto escondido num PDF ou página web faz a IVE
  agir no mundo sem ninguém ver.
- Uma memória envenenada age sem passar por um plano aprovado.
- Ela diz que fez algo que não fez ("rodou sem erro" não é prova).

## 3. Restrições

- **As mãos e a roda rodam no computador local** na primeira versão
  (decidido). O formato do que se aprende não pode depender de onde ele
  está guardado — para um dia migrar para um servidor da iPEX.
- Windows + Excel instalado são o ambiente-alvo (o `excel.py` depende de
  COM via xlwings).
- Entender e planejar tarefas inéditas exige o modelo forte (Claude, motor
  `nuvem`). O motor local (`qwen3:4b`) não faz adaptação; segue útil só para
  o que já é conhecido e simples.
- Dados de clientes reais (CNPJ, e-mail, valores): LGPD. O que vai para o
  modelo já sai do PC; nada além disso deve sair sem o usuário ver.
- **Construção didática**: o dono do projeto digita o código para aprender.
  O plano entrega trechos com a sintaxe nova explicada, não arquivos
  prontos.
- Tudo o que já existe e funciona continua valendo: portão de aprovação
  (`aprovacao.py`), jaula de caminhos e de URIs (`seguranca.py`), log de
  auditoria (`logdb.py`), porteiro (`ive/porteiro/`), servidor só em
  127.0.0.1.

## 4. Abordagens consideradas

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| **A** | Fazer crescer a IVE que existe: o `loop.py` próprio sobre a Messages API ganha plano, medida, modos, a roda (ferramenta de memória da Anthropic com armazenamento nosso), pesquisa web e novas mãos | Mais trabalho; em troca, cada peça é da iPEX, o portão e as jaulas seguem valendo, dados ficam no PC, e o loop manual é o recomendado quando há aprovação humana no meio | **Escolhida pelo dono do projeto** |
| B | Embutir o Claude Agent SDK (o harness do Claude Code) | Muita capacidade no dia 1; mas a mão principal vira um terminal no PC do cliente — string opaca que o portão não consegue julgar —, reescreve loop e motores, e a IVE vira casca de outro produto | Descartada |
| C | Managed Agents (a Anthropic hospeda loop e caixa) | Histórico e caixa ficam na Anthropic, contrariando "roda local"; as mãos (Excel, tela) estão no PC de qualquer jeito | Descartada |

## 5. O desenho

### 5.1 O caminho de um pedido

```
pedido + arquivos anexados
  → porteiro: é uma tarefa que esta empresa já conhece?
       sim → carrega o procedimento da roda (com os giros e correções)
  → ENTENDER  Claude lê arquivos, pesquisa na web se precisar
  → MEDIR + PLANEJAR  devolve um plano estruturado (5.3)
  → APROVAR   passo a passo, ou o plano inteiro (5.4)
  → EXECUTAR  mãos locais / programa na caixa (5.5, 5.6)
  → CONFERIR  relê o que fez e reporta divergências
  → a roda gira sozinha, guardando o que aconteceu (5.7)
```

### 5.2 Tarefa vira sessão (mudança de base)

Hoje `rodar()` é síncrono e `POST /executar` só responde no fim; a
autorização de escrita pelo HTTP é prévia (`permitir`). Isso não comporta
"passo a passo" nem o botão PARAR.

*Chamada do desenhista:* a tarefa passa a ser uma **sessão** mantida pelo
servidor enquanto roda:

- o loop roda numa thread de fundo; o portão, quando precisa de um humano,
  **bloqueia esperando** a resposta (mesma ideia do `threading.Event` do
  `excel.py`);
- a interface recebe os eventos ao vivo (plano proposto, passo começando,
  passo pedindo aprovação, resultado, fim) por um canal de eventos do
  servidor (SSE ou WebSocket — escolha do construtor);
- rotas novas para aprovar/negar um passo, aprovar o plano e **parar**;
- a CLI (`main.py`) continua funcionando com o portão do terminal.

**A sessão tem vários turnos** (*chamada do desenhista*). Quando o plano
diz que precisa de algo do usuário (arquivo que falta, detalhe ambíguo), ou
quando o usuário corrige o resultado no fim, a **mesma** sessão continua,
com o histórico, e refaz o trabalho. Ela termina quando o usuário a fecha.
A frase "cada tarefa começa do zero" do `PROMPT_SISTEMA` deixa de valer:
cada sessão começa com o que a roda da empresa sabe, e pode consultar o
histórico das anteriores quando precisar (5.7).

O `logdb` ganha o registro do plano e das decisões de aprovação.

**Excel e threads:** o xlwings inicializa o COM sozinho em cada thread
(medido), mas objeto COM não atravessa thread. A regra que o `excel.py` já
segue continua: nenhuma ferramenta guarda objeto do Excel entre chamadas;
cada chamada reabre o livro pelo caminho (o Excel aberto é reaproveitado).

### 5.3 Plano e medida

Depois de entender, o modelo devolve um **plano estruturado** (via saída
estruturada da API, não texto livre), com:

- resumo do que entendeu do pedido (o "entendi" que define sucesso);
- passos: o que faz, com qual mão, o que **toca** (arquivo, célula, tela,
  internet), se é reversível;
- tamanho estimado (passos, tempo aproximado);
- **o que não consegue**, com a categoria do limite:
  - *falta a mão* (ex.: não há ferramenta para aquilo);
  - *falta acesso* (ex.: vídeo atrás de login/termos de uma plataforma);
  - *fora do escopo* de trabalho de escritório;
- o que precisa do usuário (arquivo que falta, informação ambígua).

Quando não há plano executável, a resposta **ainda entrega** o entendimento
e o caminho que resolveria — o "pelo menos entendi" vale sempre.

**Nem todo pedido vira plano** (*chamada do desenhista*). Conversa ("oi")
e leitura pura ("quantas linhas tem a planilha?") são respondidas direto,
como hoje. O modelo devolve plano sempre que a tarefa tem **qualquer passo
que escreve** (rascunho ou mundo, ver 5.4). Isso evita uma chamada de
planejamento a mais em pedido simples e não deixa nenhuma escrita sem
plano.

### 5.4 Modos de execução

- **Passo a passo**: cada passo de escrita espera aprovação na interface.
- **Automático**: o plano é aprovado de uma vez e a IVE executa enquanto o
  usuário acompanha (no Excel, com o ritmo `EXCEL_RITMO`).

Regra que vale nos dois modos (*chamada do desenhista*, nascida no teste
do Excel): **dentro do rascunho, aprova em lote; efeito no mundo, aprova um
por um.** Escrever num rascunho de planilha cabe na aprovação do plano;
enviar e-mail, apagar arquivo, chamar API externa pedem confirmação
individual mesmo no automático.

Leitura continua sem portão. O botão **PARAR** existe nos dois modos e é
checado entre passos.

**Três níveis de efeito** (*chamada do desenhista*). Cada ferramenta no
`registry` declara um nível fixo, no lugar do `escrita` verdadeiro/falso:

| nível | exemplo | aprovação |
|---|---|---|
| `leitura` | `ler_planilha` | nenhuma |
| `rascunho` | `escrever_celulas` | cabe na aprovação do plano |
| `mundo` | `tocar_musica`, salvar por cima da original, enviar e-mail | uma por uma, sempre |

**Rascunho** é exatamente o que o `excel.py` já faz: a IVE nunca abre a
original; trabalha na cópia `<nome> (rascunho IVE).xlsx`, com AutoSalvamento
desligado e sem salvar. Levar o rascunho para o lugar da original é uma
ação de nível `mundo`. O `tocar_musica` continua pré-aprovado pela lista
`ESCRITAS_LIBERADAS` da interface, a exceção consciente que já existe.

**O plano aprovado é contrato, não sugestão** (*chamada do desenhista*). É
isto que impede o anti-objetivo do PDF malicioso. Cada passo do plano
declara a ferramenta e o **alvo** (arquivo, faixa de células). Depois de
aprovado:

- uma chamada de escrita que bate com um passo aprovado (mesma ferramenta,
  alvo dentro do declarado) passa;
- uma chamada **fora do plano** pausa a sessão e pede reaprovação, mostrada
  como "fora do plano", nos dois modos;
- no passo a passo, "um passo" é um passo do plano, que pode ter várias
  chamadas; elas são aprovadas juntas.

Por isso o portão muda de assinatura: além de `Pedido(ferramenta,
entrada)`, ele recebe o plano aprovado e o passo atual.

### 5.5 As mãos

| Mão | Situação | Fase |
|---|---|---|
| arquivos, PDF, CNPJ (`listar_arquivos`, `extrair_texto_pdf`, `extrair_cnpj_do_pdf`) | existem | 1 |
| planilha por trás (`ler_planilha`, `inspecionar_coluna`, `filtrar_planilha`) | existem | 1 |
| Excel ao vivo (`escrever_celulas`) | esqueleto pronto, sendo digitado | 1 |
| áudio → texto (`transcrever_audio` sobre `voz.transcrever`) | o Whisper já existe | 3 |
| pesquisa e leitura na web (ferramentas de servidor da Anthropic: `web_search_20260318`, `web_fetch_20260318`) | nova | 3 |
| programa escrito na hora (caixa fechada) | nova — ver 5.6 | 4 |
| tela genérica (`computer_toolset_20260801`) | nova; exige ambiente isolado | 5 |

Toda mão nova segue o padrão de hoje: ferramenta dedicada no `registry`,
nível de efeito declarado, jaula no que vier do modelo.

O Excel ao vivo sobe para a fase 1 porque é a única mão de **rascunho**
que existe. Sem ela, passo a passo e automático não se distinguem em
nenhuma tarefa de escritório. A interface dele (esqueleto testado nesta
conversa, sendo digitado pelo dono do projeto em `ive/tools/excel.py`):

- `escrever_celulas(caminho, celulas)`: `celulas` é uma lista de
  `{endereco, valor}`, até 100, só células únicas (`F2`), primeira aba;
  texto entra como texto (apóstrofo), número como número, fórmula não;
- confere o lote inteiro antes de abrir o Excel; relê no fim e devolve
  `divergentes`;
- ritmo em `config.EXCEL_RITMO` (segundos; 0 = robô), decidido pela pessoa,
  nunca pelo modelo;
- `parar()` aciona um `threading.Event` checado entre células;
- devolve `rascunho`, `escritas`, `pedidas`, `parado_pelo_usuario`,
  `divergentes`, `autosalvamento`, `salvo: False`.

**Pesquisa na web: livre, mas visível** (decisão do dono do projeto). As
ferramentas de servidor da Anthropic rodam do lado deles, fora do portão;
a gente só vê a busca depois que ela aconteceu. Então:

- cada busca e cada página lida aparecem ao vivo na trilha da sessão;
- o prompt proíbe dado pessoal (CPF, nome de cliente pessoa física,
  e-mail) na busca — é uma regra pedida ao modelo, não uma trava;
  consultar CNPJ, que é dado público de empresa, segue permitido;
- teto de buscas por sessão (`max_uses`);
- o que ela aprende pesquisando vira nota de conhecimento na roda (5.7).

### 5.6 O ataque novo: programa escrito na hora

Quando nenhuma mão alcança (ex.: um XML de nota fiscal sem leitor), a IVE
escreve um programa e o roda numa **caixa fechada**: só cópias dos arquivos,
sem internet, com tempo limite. Se funciona e passa na conferência, o
programa vira **técnica** guardada no procedimento daquela empresa — da
próxima vez não precisa inventar de novo.

**Onde fica a caixa — decisão pendente do dono do projeto:**

- na nuvem da Anthropic (ferramenta `code_execution`): pronta, Python com
  pandas/openpyxl/pdfplumber, sem internet; mas os arquivos sobem para lá e
  o contêiner persiste até 30 dias;
- no PC (Windows Sandbox ou contêiner): os dados ficam, mas a caixa é
  nossa para montar e manter.

### 5.7 A roda (memória por empresa)

**Mecanismo:** a ferramenta de memória da Anthropic (`memory_20250818`,
cliente) — o modelo lê e escreve arquivos num diretório `/memories`, e
**nós** implementamos onde eles ficam. Na v1, uma pasta local por empresa,
fora de `dados/` (memória não é dado de cliente). Trocar o armazenamento
por um servidor no futuro não muda o formato.

**Um procedimento = um arquivo**, com:

- nome e exemplos de pedidos que o disparam (alimentam o porteiro);
- os passos **com lacunas** (`fechamento de {mês} da empresa {X}`), nunca a
  resposta pronta e nunca dado de cliente (CNPJ, e-mail, valores);
- giros, data e resultado de cada um;
- correções recebidas;
- técnica (programa) associada, se houver.

**O formato é nosso, não texto livre** (*chamada do desenhista*). O modelo
escreve pela ferramenta de memória, mas o armazenamento que nós
implementamos **valida** cada escrita: o arquivo precisa seguir o formato
do procedimento (cabeçalho com nome, gatilhos, giros; passos; técnica), e
é recusado se trouxer algo com cara de dado de cliente (CNPJ, e-mail,
valores — os mesmos padrões que as ferramentas de PDF já reconhecem). Um
formato estruturado é o que permite, no futuro, repetir um procedimento
dominado com menos modelo ou com o modelo local.

**De onde vem a economia numa tarefa conhecida, na v1** (*chamada do
desenhista*): o Claude continua entendendo e planejando, mas com o
procedimento no contexto. Ele explora menos, pergunta menos e erra menos.
Ele mesmo encontra o procedimento navegando a pasta de memória. O porteiro
reconhecer tarefas antes de qualquer chamada ao modelo fica para depois:
com um ou dois exemplos por procedimento, e um modelo que só recarrega
quando o servidor reinicia, ele ainda não ganha do Claude nessa busca.
Repetir um procedimento sem modelo nenhum, ou com o modelo local, é
futuro, e o formato estruturado deixa essa porta aberta.

**Guarda tudo, sem perguntar** (decisão do dono do projeto). A IVE lembra
de tudo, sem opção de desligar e sem pedir ao usuário que revise o que foi
guardado. São duas camadas:

1. **Histórico completo**: tudo o que já passou pela IVE naquela empresa —
   pedidos, planos, o que cada ferramenta leu e devolveu, respostas. O
   `logdb` já guarda isso hoje para auditoria; ele ganha uma ferramenta de
   leitura (`consultar_historico`) para a IVE buscar no próprio passado
   ("o que eu respondi sobre o boleto da Alfa em agosto?").
2. **A roda**: os procedimentos (com lacunas e sem dado de cliente, para
   valer para a vertente) e as **notas de conhecimento** — o que ela
   aprendeu sobre um assunto, inclusive pesquisando na web, sempre com a
   fonte e a data.

**Quando a roda gira:** ao fim de cada sessão, sozinha. Para não aprender o
próprio erro com a mesma convicção do acerto, cada giro guarda **o que
aconteceu**, colhido sem perguntar nada a ninguém:

- a conferência do fim bateu ou não (ex.: `divergentes` do Excel);
- o usuário corrigiu durante a conversa ("não, era a coluna G") —
  correção pesa mais que acerto;
- o usuário refez ou desfez o trabalho depois.

Sessão que termina sem correção e com a conferência limpa conta como
acerto.

**O que protege a memória, já que ninguém a revisa:** o plano como
contrato (5.4). Um PDF ou uma página com instrução escondida pode até
entrar na memória, mas não age sozinho: tudo o que escreve ainda passa por
um plano aprovado antes de executar, e o que estiver estranho aparece ali.
Nota de conhecimento vinda da web é guardada como referência, com fonte,
nunca como instrução.

**Inspeção para suporte e LGPD** (*chamada do desenhista*). O usuário não
precisa saber o que foi guardado, mas a iPEX precisa conseguir abrir,
consertar e apagar a memória de uma empresa: para dar suporte quando algo
der errado, e porque a LGPD dá ao titular dos dados o direito de pedir a
exclusão. Fica como ferramenta administrativa, fora do fluxo do usuário.

**Isolamento:** v1 = uma instalação, uma empresa (identificador em
`config`). Nenhum caminho de código lê a pasta de outra empresa.

### 5.8 Anexos

*Chamada do desenhista.* Anexar arquivo entra na fase 1: uma rota de
envio grava o anexo em `dados/anexos/<sessão>/`, dentro da jaula, onde as
ferramentas atuais já conseguem ler. Os tipos aceitos continuam os da
jaula hoje (`.xlsx`, `.xls`, `.csv`, `.pdf`, `.txt`). Cada tipo novo (XML
de nota, áudio, imagem) entra junto com a mão que sabe lê-lo, na fase dela.

### 5.9 O Claude como professor

Ideia do dono do projeto, e ela já está no desenho: o **primeiro giro** de
toda tarefa é o Claude ensinando — ele entende, planeja, e o procedimento
que nasce disso fica com a IVE. Quanto mais a roda gira, menos a IVE
precisa do modelo caro: o porteiro reconhece a tarefa, o procedimento
guia, e o modelo trabalha menos.

Futuro possível (não agora): usar os pedidos já resolvidos como exemplos
para treinar o porteiro ou um modelo local. Antes de treinar um modelo de
linguagem com respostas do Claude, ler os termos comerciais da Anthropic,
que restringem esse uso.

## 6. Como medir

Banco de testes: o escritório contábil que o projeto já simula
(`dados/clientes_agosto.xlsx`, boletos em PDF, CNPJ), com tarefas que a IVE
nunca viu. Para cada tarefa:

- **entendeu?** (julgado por pessoa: o resumo do plano bate com o pedido);
- **o plano é executável e honesto?** (limites declarados corretos);
- **giros até acertar**;
- **tokens e tempo por giro** — a curva deve cair conforme a roda gira.

## 7. Fases

1. Tarefa como sessão (com vários turnos) + plano/medida + plano como
   contrato + níveis de efeito + modos + PARAR + anexos, com as mãos que já
   existem e o Excel ao vivo.
2. A roda: memória automática por empresa (histórico consultável,
   procedimentos, notas de conhecimento), formato validado, sinais de
   acerto e correção, inspeção para suporte.
3. Mãos novas: áudio, pesquisa web.
4. Caixa de programas (depois da decisão de 5.6).
5. Tela genérica, em ambiente isolado.

Plano da fase 1: `docs/superpowers/plans/2026-12-10-fase-1-sessao.md`.

**Cada fase ganha o seu plano de implementação** (*chamada do desenhista*).
O primeiro cobre só a fase 1: com o código entregue em trechos explicados
para o dono do projeto digitar, um plano das cinco fases seria grande
demais, e a fase 4 depende da decisão de 5.6. A fase 1 já usa a
assinatura do portão e os níveis de efeito na forma final, para a fase 2
não precisar desfazê-los.

## 8. O que fica para o construtor

- Formato exato do plano estruturado e do arquivo de procedimento.
- SSE ou WebSocket; formato dos eventos.
- Quantos giros contam como "dominado" (4 é a imagem, não regra).
- Como a interface mostra plano, passo pendente, "fora do plano" e a trilha
  ao vivo (buscas incluídas) — seguindo a identidade visual atual do `ui/`.
- Como a ferramenta administrativa de inspeção da memória é acessada.
- Modelo usado no planejamento (segue configurável em `IVE_MODELO`); medir
  antes de trocar.
