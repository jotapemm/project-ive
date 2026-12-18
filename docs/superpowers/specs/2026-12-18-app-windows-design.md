# A IVE como app de Windows — desenho

Esboço vivo, para abrir no navegador: [2026-12-18-app-windows-esboco.html](2026-12-18-app-windows-esboco.html).
Os dados dele são inventados.

## Por quê

Hoje, para usar a IVE, alguém abre dois terminais e um navegador. Quem trabalha num
escritório não faz isso. A IVE precisa ser um programa: abre com dois cliques, fica por
perto enquanto a pessoa está no Outlook e no Excel, e chama quando precisa dela.

É também o que dá para mostrar e vender: um produto com cara própria, e não uma página.

**Deu certo quando** uma pessoa do financeiro, sem terminal e sem ajuda, abre a IVE, pede
"prepara a compensação de dezembro" pela ilha, volta para o Excel, percebe de longe que a
IVE ficou roxa e resolve ali mesmo.

## O que já foi decidido pelo dono

- App de Windows em **Electron**. Se a memória virar problema, a casca migra para Tauri.
- Duas peças: a **ilha**, flutuando no topo da tela, e a **janela grande**.
- A estrutura do esboço: menu à esquerda, centro com o que está acontecendo, plano à
  direita e, embaixo, as abas Tabela, Terminal e Mapa de execução.
- Identidade da **iPEX**. O roxo é a única cor da marca.
- A IVE é **feminina** e tem um rosto com expressões, que olha em várias direções e leva
  as bochechas junto.
- Rosto **branco normalmente e roxo quando é a vez da pessoa**.
- Na hora de ouvir, **o rosto entra no lugar da esfera de pontinhos**.
- Serve a dois perfis: simples para o escritório, modo avançado para quem acompanha.

## O que não entra

- **Mãozinhas** fazendo gestos enquanto ela explica: ideia aprovada, para mais adiante.
- WhatsApp e celular. Cada um é um projeto, e a tela não mostra o que ainda não existe.
- Conta iPEX na internet. É outro projeto; a entrada com nome continua como está.
- Atualização automática, Mac e Linux.
- Um terminal de verdade, onde se digita comando.

**O que faria isto dar errado, mesmo funcionando:** a ilha atrapalhar quem está digitando
no Excel; a IVE parecer travada enquanto o modelo local pensa; ou a tela mostrar progresso
inventado.

## Abordagens consideradas

**A casca.** Electron (escolhida): a interface React já existe e roda igual, e é o caminho
com mais material. Tauri é mais leve, mas pede Rust. pywebview é o mais simples, mas a ilha
transparente por cima dos outros programas ficaria frágil.

**Como a ilha e a janela mostram a mesma conversa.**

1. **As duas escutam o servidor** (escolhida). A sessão já guarda os eventos numerados, e
   quem chega depois lê desde o zero. Uma pergunta respondida na ilha some da janela sozinha,
   porque a resposta também é um evento.
2. A janela manda e a ilha copia dela. Parece mais simples, mas com a janela fechada a ilha
   ficaria cega, e é justamente aí que ela importa.

**De onde sai a tabela.** Do resultado da ferramenta, direto para a tela (escolhida). A
alternativa é o modelo escrever a tabela na resposta: lento no qwen, e ele erra número.

## Como fica por dentro

```
 Electron (app/)                        Python (ive/), um processo só
 ┌───────────────────────────┐          ┌────────────────────────────┐
 │ processo principal        │ liga e   │ servidor FastAPI           │
 │  servidor · bandeja ·     │ vigia    │  127.0.0.1, porta sorteada │
 │  atalho · janelas         ├─────────►│  exige o crachá            │
 ├─────────────┬─────────────┤          │                            │
 │ ilha (ui/)  │ janela (ui/)│◄─────────┤  sessão → eventos (SSE)    │
 └─────────────┴─────────────┘          └────────────────────────────┘
```

### A casca (`app/`)

- **Liga o servidor** numa porta livre e espera `/saude` responder. A janela aparece na hora,
  com a marca, e a interface entra quando ele responde: sem isso a pessoa acha que não abriu
  e clica de novo. Se o servidor cair, religa uma vez. Se cair de novo, diz o que houve e oferece
  "Tentar de novo" e "Abrir o registro".
- **Um app só:** abrir de novo traz a janela que já existe.
- **Fechar a janela não encerra a IVE.** Ela fica na bandeja e na ilha, e avisa isso na
  primeira vez. "Sair", na bandeja, encerra tudo; com um trabalho em andamento, pergunta antes.
- **Na saída, o processo Python vai junto.** Não sobra servidor órfão segurando o Excel.
- **A interface vem da pasta compilada** (`ui/dist`), por um endereço próprio do app que
  repassa `/api` ao servidor. `api.ts` não muda, e o microfone funciona porque o endereço
  conta como seguro.
- **A versão de navegador continua funcionando**, inclusive o `?q=` que vem da landing.

### Segurança

- **Crachá:** a cada abertura a casca sorteia um código, e o servidor recusa pedido sem ele.
  Hoje qualquer programa do PC conversa com o servidor. Sem a variável do crachá, no
  desenvolvimento, tudo segue como é.
- As telas rodam isoladas, sem acesso ao Node. A ponte entre tela e casca tem só as funções
  que a tela usa: estado da sessão, mostrar ou esconder janela, atalho e perfil.
- As telas não navegam para fora. Link `https` abre no navegador do Windows; o resto é
  recusado. A única permissão concedida é o microfone.
- As regras de escrita não mudam: plano, portão e "a IVE nunca salva" continuam no Python.

### A conversa, compartilhada

- O pedaço de `App.tsx` que cuida da sessão (hoje com mais de mil linhas, junto com a tela)
  vira um arquivo próprio, usado pela ilha e pela janela.
- As duas telas combinam **qual** é a sessão atual pelo `localStorage`, que dividem por terem
  a mesma origem. O conteúdo é sempre do servidor.
- Uma conversa ativa por vez. "Novo" encerra a atual nas duas telas.
- Esconder a janela **não** encerra a sessão. Hoje sair da página encerra, e isso continua
  valendo no navegador.

### Eventos novos no servidor

| Evento | Leva | Para quê |
|---|---|---|
| `pedido` | o texto da pessoa | o que foi pedido na ilha aparece na janela |
| `ferramenta` | nome, começou ou terminou, erro, número do passo | acender o passo atual no plano |
| `andamento` | feitos, total, o quê | "9 de 13" de verdade, contado pelo código |
| `dados` | nome da ferramenta e o resultado inteiro | a aba Tabela |
| `lembrou` | o resumo da receita usada | a piscadinha |

`andamento` só sai de ferramenta que sabe contar; a primeira é `preparar_envios`. Sem ele, a
tela mostra o passo e o tempo decorrido, e nunca uma porcentagem. `dados` só sai de
ferramenta marcada para aparecer em tabela.

## O rosto

Desenhado em SVG por código, sem imagem. A conta (expressão e olhar → formas) fica num
arquivo sem React, com teste; o componente só desenha. Medidas, cores e os dez conjuntos de
valores são os do esboço.

**A cor diz uma coisa só:** roxa = a IVE está parada esperando pela pessoa.

| Expressão | Quando | Cor |
|---|---|---|
| Pronta | sessão parada | branca |
| Ouvindo | microfone gravando; o olho abre com o volume da voz | branca |
| Pensando | rodando, sem ferramenta em uso | branca |
| Focada | ferramenta em uso | branca |
| Tua vez | pergunta de plano, passo ou ação no mundo | **roxa** |
| Séria | pergunta de algo fora do plano | **roxa** |
| Achei um problema | erro, ou a tabela tem cliente com pendência | branca |
| Fechou | terminou sem pendência; dura 4 segundos | branca |
| Piscadinha | reconheceu um trabalho que já fez; dura 1,5 segundo | branca |
| Cochilando | 10 minutos sem uso | branca |

Se duas valem ao mesmo tempo: ouvindo, depois a vez da pessoa, depois problema, depois o resto.

- **Olhar:** com a janela em uso, ela acompanha o mouse. Trabalhando, olha para o lado em que
  a coisa muda (plano ou tabela). Os olhos nunca saem do círculo.
- **Nascimento:** na abertura, o pingo roxo do "ive" pula, cresce e clareia até virar o rosto.
  Uma vez por abertura.
- **Cor nunca vai sozinha:** todo estado tem também texto na tela e para leitor de tela.
- Com "reduzir movimento" ligado no Windows, só a expressão troca. Escondida ou cochilando,
  a animação para: o processador é do modelo local.
- **Voz:** a IVE passa a falar de si no feminino, no prompt e nas telas, e a voz padrão passa
  a ser a feminina quando estiver instalada. Ela é mais lenta que a masculina, então a
  resposta é falada frase por frase.

## A ilha

Uma faixa pequena, que nasce no topo e no centro da tela, por cima dos outros programas.

| Estado | Mostra |
|---|---|
| Quieta | só o rosto; o atalho nos primeiros segundos, e os botões quando o mouse passa |
| Ouvindo | rosto grande, "ouvindo" e Cancelar |
| Escrevendo | rosto e uma linha de texto |
| Trabalhando | rosto, quadradinhos do plano, passo atual, contagem e Parar |
| Tua vez | rosto roxo, a pergunta numa frase e os botões |
| Fechou | rosto, o resultado em uma linha e Abrir |

- **Não rouba o teclado.** Aparecer e mudar de estado nunca tira o cursor do Excel. O foco só
  vai para ela quando a pessoa a chama ou clica para escrever.
- **Atalho: Ctrl + Alt + I**, trocável nos ajustes. Ctrl + Espaço, que estava no primeiro
  esboço, seleciona a coluna inteira no Excel. Se outro programa já usa o atalho, a IVE avisa.
- **O atalho é de apertar, e não de segurar:** aperta e ela ouve; aperta de novo, ou fica 2
  segundos em silêncio, e ela entende. Esc cancela. O Electron avisa quando a tecla desce, mas
  não quando sobe. Dentro da janela, segurar Espaço continua valendo.
- **Plano se aprova na ilha só quando cabe nela:** até três passos, sem limite declarado. Maior
  que isso, o botão é "Ver o plano" e abre a janela. Ninguém aprova o que não leu.
- **Escrita fora do plano** se decide na janela, onde aparece o que ela ia fazer. Na ilha dá
  só para recusar.
- **"Sim" falado não aprova.** Transcrição erra, e aprovação é clique ou tecla.
- Dá para arrastar para qualquer lugar da tela, levar para outro monitor e esconder. Programa em tela cheia
  esconde a ilha, menos quando ela está roxa.

## A janela grande

**Esquerda.** A marca; "Novo"; as conversas; as rotinas da empresa; as conexões; os ajustes; e
a chave do modo avançado.

- *Conversas* vêm do registro que já existe, agrupadas por sessão. Abrir uma antiga é só
  leitura, com "Pedir de novo".
- *Rotinas* vêm da configuração da empresa. Clicar escreve o pedido na caixa, com o mês atual,
  e não envia.

**Centro.** Sem conversa: o rosto, a saudação e a caixa. Trabalhando: o rosto, uma frase grande
com o que está acontecendo e o passo. Com resposta: a conversa, com o rosto pequeno ao lado da
fala dela. As ondas de caracteres continuam no fundo e acalmam atrás do texto.

**Direita.** O plano como linha de estações quadradas, com o passo atual aceso; a contagem por
situação; e os botões. Sem plano, o painel some e o centro ocupa o espaço.

**Embaixo.**

- **Tabela** (os dois perfis): uma linha por cliente, filtro por situação, motivo por extenso.
  Linha que acabou de mudar fica acesa. Só leitura.
- **Terminal** (avançado): o que a IVE fez, linha por linha, com hora. Não aceita comando.
- **Mapa de execução** (avançado): pedido, plano, cada ferramenta com tempo e resultado, e cada
  decisão da pessoa. Vem do registro, e por isso serve também para trabalho antigo.

**Tamanho:** mínimo de 960 × 640. Estreita, o plano desce para uma gaveta e o menu vira ícones.

**Perfil.** O modo avançado só muda o que aparece. Não é barreira de segurança e não tem senha.

### Conexões

Uma lista com o que a IVE alcança neste computador, conferida por código com prazo curto:
modelo local (Ollama), Excel, Outlook clássico, pastas das rotinas, microfone e voz. Cada uma
está ligada, desligada ou com problema, e diz em uma frase o que fazer. Verificar nunca abre
programa nem lê conteúdo. O novo Outlook aparece como "precisa do Outlook clássico".

**VoiceStudio** (github.com/debpalash/voicestudio) entra aqui, como uma conexão opcional. É
um programa à parte, que roda no computador e tem API local: com ele aberto, a voz dele
aparece nos Ajustes; fechado, vale a voz que já vem com a IVE. Antes de ligar os dois, duas
conferências: a velocidade num PC sem placa de vídeo, e uma voz com licença comercial, porque
a que vem por padrão (OmniVoice, CC-BY-NC) não pode ser usada para vender. Ele não vai junto
no instalador: o código é AGPL-3.0.

## O visual

Os valores vêm do esboço: fundo `#050509`, painéis `#0b0b12`, texto `#f2f2f7`, secundário
`#a3a3b3`, bordas `#2c2c3b`, roxo `#8257f5` e `#a08cff` quando vira texto. Archivo nos títulos e
textos, JetBrains Mono em números e registro, as duas dentro do app. Sinais são quadrados.
Frase afirmativa grande termina com o ponto roxo. Verde, amarelo e vermelho só aparecem como
quadradinho de situação, sempre com o nome ao lado.

Saem de cena:

- **A escolha da cor de fundo**, em Personalizar. O rosto branco some num fundo claro. Um tema
  claro desenhado de verdade pode vir depois.
- **"Projetar" e "Desenvolver"** no menu. Não têm nada atrás.
- **A esfera**, quando o rosto assumir a voz.

## Quando algo dá errado

| O que acontece | O que a pessoa vê |
|---|---|
| O Python não liga | a frase do que houve, "Tentar de novo" e "Abrir o registro" |
| Ollama fechado | "O modelo local está desligado. Abra o Ollama." e o pedido guardado na caixa |
| Servidor cai no meio | "Perdi o fio desta conversa. Nada foi salvo por mim." e uma conversa nova |
| Microfone negado | o caminho no Windows para liberar; escrever continua funcionando |
| Nada de novo há 30 segundos | o tempo correndo e "o modelo local está pensando", nunca uma barra falsa |
| Pergunta esperando há 5 minutos | um aviso do Windows, uma vez |

## A voz entra na conversa

Hoje a tela de voz faz pedidos avulsos, sem plano e sem memória da conversa: falando, não dá
para preparar nada que escreva. A fala passa a entrar na mesma sessão do texto, com plano e
aprovação.

## Ordem de construção

Cada etapa é um plano e um PR, e deixa o app funcionando.

1. **O programa abre:** casca, servidor, crachá, bandeja e um app só, com a interface atual
   dentro.
2. **A cara nova:** identidade da iPEX, o rosto, a voz na sessão e o feminino.
3. **A ilha.** A partir daqui dá para demonstrar.
4. **O painel:** eventos novos, plano vivo, Tabela, Terminal, Mapa e conversas antigas.
5. **Conexões e perfil**, com o VoiceStudio como voz opcional.
6. **O instalador:** Python junto, dados da pessoa fora da pasta do programa e conferência do
   Ollama na primeira abertura. Sem assinatura digital paga, o Windows avisa que o programa é
   desconhecido; isso se decide antes de entregar a um cliente.

Os rascunhos no Outlook são outra frente e não esperam por esta.

## Como se confere

- **Python (pytest):** crachá (sem, errado, certo e desligado), cada evento novo, a ordem dos
  eventos e as rotas de conexões, rotinas e conversas.
- **Interface (`node --test`):** estado → expressão, com as prioridades; olhar sempre dentro do
  círculo; quando o plano cabe na ilha; eventos → tela para duas telas ao mesmo tempo.
- **App, à mão e com lista no PR:** abrir duas vezes, fechar e reabrir a janela, sair com
  trabalho andando, matar o Python, digitar no Excel enquanto a ilha muda, dois monitores,
  zoom do Windows em 125% e 150%, e só teclado.
- **Memória e processador** medidos parados e trabalhando, e anotados no PR da etapa 3. É o
  número que decide se um dia vale ir para o Tauri.

## Fica com quem constrói

Nomes de arquivo, formato exato das rotas e dos eventos, ferramenta de empacotar, curvas de
animação e a divisão da tela em componentes.

## Para depois

Mãozinhas, tema claro, WhatsApp, celular, atualização automática, conta iPEX e abrir o app
direto da landing.
