# Entrega — Fase 1: a tarefa vira conversa

Branch `fase-1-sessao`. **Nada está commitado.** Você commita arquivo por
arquivo com as mensagens da seção [Mensagens de commit](#mensagens-de-commit).

- Backend: **178 testes passando** (eram 51). `.venv/Scripts/python -m pytest -q`
- Interface: `cd ui; npm run build` sem erro de tipo.
- Revisão final: um revisor novo, que não viu o código nascer, leu o branch
  inteiro. Ele não achou nada crítico e achou 2 bugs importantes. Corrigi esses
  dois e mais 4 que reclassifiquei como importantes (ver
  [O que a revisão achou](#o-que-a-revisão-achou)).
- **Falta a Tarefa 10**: Claude de verdade + Excel de verdade, de ponta a
  ponta. Ela gasta token e abre o Excel, então só rodo com o teu sim.

Para ver o código de cada bloco: no app, o painel de diff; no terminal,
`git diff HEAD -- <arquivo>`. Os arquivos novos você lê inteiros. Este
guia diz **o que** cada bloco faz, **por que** está ali e **qual teste
prova**.

---

## O caminho de uma mensagem

Antes dos arquivos, o mapa. É isto que acontece quando a pessoa escreve
"marca conferido na coluna F da planilha de agosto":

```
App.tsx  enviar()
  └─ POST /sessoes/{id}/mensagens          servidor.py
       └─ Sessao.mandar()                   sessao.py   (estado → rodando, solta a thread)
            └─ Tarefa.turno(texto)          loop.py     (histórico + contrato vivem aqui)
                 ├─ motor.conversar()       motores/    (Claude responde: propor_plano)
                 ├─ _propor()               loop.py     → plano.ler_plano() valida
                 │    └─ decidir_plano      sessao.py   → evento "plano" + "pergunta"
                 │         ⇣ SSE  GET /sessoes/{id}/eventos
                 │       CartaoPlano        Plano.tsx   (pessoa clica "Aprovar e acompanhar")
                 │         ⇡ POST /sessoes/{id}/respostas
                 ├─ motor.conversar()       (Claude pede escrever_celulas)
                 ├─ _julgar()               loop.py     → plano.classificar() = "livre"
                 └─ _executar()             tools/excel.py  (escreve no RASCUNHO, célula a célula)
       evento "resposta" → balão da IVE; estado → pronta
```

Três ideias seguram tudo:

1. **Três níveis de efeito.** `leitura` roda livre. `rascunho` escreve
   numa cópia e é decidido pelo plano. `mundo` não tem volta (tocar música,
   mandar e-mail) e pergunta sempre.
2. **O plano é um contrato.** A pessoa aprova uma vez; as escritas que o
   plano cobre (mesma ferramenta, mesmo arquivo, células dentro da faixa)
   rodam. O que não estiver coberto volta a perguntar ("fora do plano").
3. **A conversa lembra.** O histórico vive na sessão, de turno em turno,
   até a pessoa fechar a conversa.

---

## Arquivo por arquivo

Na ordem em que sugiro commitar: cada um depende só dos anteriores.

### 1. `ive/registry.py` — os três níveis de efeito

**O que mudou**
- `EFEITOS = ("leitura", "rascunho", "mundo")`.
- `@ferramenta(...)` passa a exigir `efeito=`. Uma ferramenta de
  `rascunho` exige também `alvo=`: uma função que descreve **onde** a
  chamada vai escrever (`Alvo(arquivo, enderecos)`).
- Funções novas: `efeito(nome)`, `eh_escrita(nome)` (tudo que não é
  leitura) e `alvo_de(nome, entrada)`.
- A descrição que vai para o modelo ganha o prefixo `[rascunho] ` ou
  `[mundo] `, para ele saber o peso do que está pedindo.

**Por quê.** Antes era só "lê" ou "escreve", e toda escrita perguntava.
Escrever numa cópia que a pessoa revisa e tocar música no Spotify não têm
o mesmo risco. O `Alvo` existe para o plano conseguir comparar a
chamada com o passo aprovado.

**Teste:** `test_ferramentas.py` → `test_so_essas_ferramentas_escrevem`,
`test_efeito_invalido_recusado`, `test_rascunho_sem_alvo_recusado`,
`test_descricao_avisa_o_modelo_do_efeito`.

### 2. `ive/tools/spotify.py`

Uma linha: `tocar_musica` ganha `efeito="mundo"`. Abrir o app e tocar não
se desfaz, então pergunta sempre (ou vem pré-aprovado no `permitir`).

### 3. `ive/seguranca.py` — a chave do arquivo

**O que mudou.** Entram `MARCA_RASCUNHO = " (rascunho IVE)"` e
`chave_de_arquivo(caminho)`. A função passa o caminho pela jaula de
sempre (`caminho_seguro`), tira a marca de rascunho, faz o caminho ficar
relativo a `dados/` e o põe em minúsculas.

**Por quê.** O plano fala "clientes_agosto.xlsx", mas a ferramenta escreve
em "clientes_agosto (rascunho IVE).xlsx", e o modelo pode escrever
"./Clientes_Agosto.xlsx". Os três têm que contar como **o mesmo
alvo**, e um arquivo diferente nunca pode contar.

**Teste:** `test_mesmo_arquivo_escrito_de_jeitos_diferentes`,
`test_arquivo_diferente_tem_outra_chave`, `test_chave_de_arquivo_respeita_a_jaula`.

### 4. `ive/config.py`

- `EXCEL_RITMO` (env `IVE_EXCEL_RITMO`, padrão 0,6 s): a pausa entre
  células para a pessoa acompanhar.
- `MAX_ANEXO_MB` (env `IVE_MAX_ANEXO_MB`, padrão 25).
- `PROMPT_SISTEMA`:
  - a linha "Você não tem memória…" vira "Dentro de uma conversa você
    lembra do que já foi dito e feito.";
  - entra o bloco **"Como você planeja:"**, com 4 regras: propor o plano
    antes de qualquer `[rascunho]`, um passo por arquivo e faixa, `[mundo]`
    sempre no plano, e dizer o que falta.

### 5. `requirements.txt`

`xlwings>=0.37`, com o comentário dizendo que só roda no Windows com o
Excel instalado.

### 6. `ive/tools/excel.py` (novo) — a mão no Excel

**O que faz `escrever_celulas(caminho, celulas)`**
1. **Confere o lote inteiro antes de abrir o Excel.**
   - No máximo 100 células.
   - Cada endereço tem que ser uma célula só (`F2`; nada de `A:A` nem
     `Plan2!A1`).
   - Cada valor tem que ser texto ou número.

   Um endereço errado na célula 40 não pode aparecer com 39 já escritas.
2. **Abre a cópia** "<nome> (rascunho IVE).xlsx", nunca a original.
   Desliga o AutoSalvamento **só se estava ligado** (dentro do OneDrive
   o Excel grava sozinho em segundos).
3. **Escreve célula por célula**:
   - com `select()` + `sleep(EXCEL_RITMO)`, para a pessoa ver acontecer;
   - checando o freio (PARAR) antes de cada célula.
4. **Lê de volta o que escreveu** e devolve as `divergentes`: "rodou sem
   erro" não é prova.
5. **Nunca salva** (`"salvo": False`). Quem salva é a pessoa, no Excel.

**Detalhes que ensinam**
- `_literal(valor)` põe apóstrofo no texto, senão o Excel vira "01/02"
  em data e "007" em 7.
- `parar()` puxa o freio e `liberar()` solta. **Quem solta é a sessão,
  nunca a ferramenta.** Esse foi o bug #1 da revisão: a ferramenta soltava
  o freio logo depois de abrir o Excel, então um PARAR apertado durante a
  abertura (uns 6 s na primeira vez) era apagado e o lote saía inteiro.
- `_alvo(entrada)` descreve a chamada para o contrato: a chave do arquivo
  e os endereços em maiúsculas.

**Teste:** `test_endereco_fora_do_formato_recusado`,
`test_texto_vai_como_texto_e_numero_como_numero`, `test_alvo_do_excel` e
`test_parar_durante_a_abertura_do_excel_vale` (usa um Excel de mentira:
nenhum teste abre o Excel de verdade).

### 7. `ive/tools/__init__.py`

`from . import excel  # noqa: F401`: importar é o que registra a
ferramenta no cardápio.

### 8. `ive/plano.py` (novo) — o contrato

**O que tem**
- `NOME = "propor_plano"`: uma ferramenta **de controle**. Não fica no
  registry, porque não é uma mão: quem atende o pedido dela é o próprio
  loop.
- `especificacao()`: o schema estrito (`additionalProperties: false`, todo
  campo obrigatório). O campo `ferramenta` de cada passo é um `enum` com as
  ferramentas que existem de verdade, para o modelo não inventar mão.
- As dataclasses `Passo`, `Limite` e `Plano`, todas `frozen=True`: um plano
  aprovado não muda.
- `ler_plano(entrada)` valida o que o modelo mandou:
  - a ferramenta existe;
  - o passo de rascunho tem alvo dentro da jaula e uma faixa válida
    (`F2:F9`).

  Plano torto vira `ErroDePlano`, que volta ao modelo como erro para ele
  corrigir.
- `cobre(passo, ferramenta, alvo)`: mesma ferramenta, mesma chave de
  arquivo, e **todos** os endereços dentro da faixa. Uma célula fora tira o
  lote inteiro.
- `classificar(...)`: o juiz. Não pergunta nada; só diz que tipo de
  pergunta a chamada exige:

```python
nivel = registry.efeito(ferramenta)
if nivel == "leitura":
    return "livre", None          # ler nunca pergunta
if nivel == "mundo":
    return "mundo", passo         # pergunta SEMPRE, com ou sem plano
# rascunho:
if plano is None or not cobrem:
    return "fora_do_plano", None  # nada aprovado cobre → pergunta
if modo == "automatico":
    return "livre", cobrem[0]     # aprovado uma vez, roda
return "passo", cobrem[0]         # passo a passo: confirma cada passo
```

**Por quê.** É o coração do desenho (spec §5.2–5.4). Repare que todo
caminho de dúvida cai em "pergunta". Um modo desconhecido se comporta
como passo a passo, e uma chamada que não dá para descrever vira "fora do
plano". Esquecer alguma coisa nunca vira permissão.

**Teste:** `tests/test_plano.py` (29 testes).

### 9. `ive/aprovacao.py` — o portão aprende o plano

- `Pedido` ganha `tipo` (`passo` / `fora_do_plano` / `mundo`) e `passo`.
  O `resumo()` começa com "fora do plano: " ou "passo 2 (marcar): ", que é
  o texto que a pessoa lê.
- `DecisaoPlano(aprovado, modo, motivo)` e o tipo `PortaoDePlano`.
- `recusar_plano` é o padrão: quem esquece de passar um aprovador de
  plano ganha recusa, não permissão.
- `plano_no_terminal` pergunta no CLI com
  `[a]utomático / [p]asso a passo / [N]ão`.
- `permitir_apenas(...)` (o pré-aprovado do HTTP) agora libera **só**
  `mundo`. Rascunho quem decide é o plano.

### 10. `ive/logdb.py` — toda decisão gravada

- Nova tabela `decisoes`: quem decidiu o quê, sobre qual resumo, com qual
  motivo, e o plano que a pessoa viu (em `dados`).
- A coluna `sessao` entra em `execucoes`, para juntar os turnos de uma
  mesma conversa.
- `registrar_decisao(...)` é a função nova, e `detalhe(id)` passa a trazer
  as decisões.

**Por quê:** o princípio 3 do README, "grava tudo". Aprovar sem deixar
rastro seria um portão que não dá para auditar.

**Teste:** `tests/test_logdb.py` (3 testes).

### 11. `ive/motores/base.py`, `nuvem.py`, `local.py` — `anotar_pedido`

O motor ganha `anotar_pedido(historico, texto)`, que põe a próxima fala da
pessoa num histórico que já existe.

- **Nuvem:** se o histórico já termina numa fala da pessoa (o turno
  anterior foi cortado), o texto **se junta** a ela, em vez de virar uma
  segunda mensagem `user` seguida. Uma string vira uma lista de blocos para
  caber o bloco novo.
- **Local:** só acrescenta, porque o Ollama aceita.

**Teste:** os 4 testes `anotar_pedido` em `test_motores.py`.

### 12. `ive/loop.py` — de função para conversa

**O que mudou.** `rodar()` virou a classe `Tarefa`, que **guarda o
histórico e o contrato** entre turnos. `rodar()` continua existindo como
"uma Tarefa de um turno só", para o CLI e o `/executar` antigo.

O `turno(texto)`, em ordem:
1. Abre a execução no log e põe o texto no histórico (`abrir` na primeira
   vez, `anotar_pedido` nas seguintes).
2. Monta o cardápio: as ferramentas do registry **mais** o `propor_plano`.
3. Em cada ida ao modelo, checa o PARAR antes.
4. Resposta cortada ou recusada **não entra** no histórico: pode
   terminar num `tool_use` pela metade, e a API recusaria o turno seguinte.
5. Para cada ferramenta pedida, `_atender`:
   - se é o plano, `_propor`;
   - se não, `_julgar` (pelo `classificar`), que pergunta se precisar, e
     depois `_executar`.

**Regra de ouro da API.** Todo `tool_use` precisa do seu `tool_result`. Por
isso:
- um PARAR no meio do lote responde as chamadas que faltam com "Parado
  pela pessoa antes de executar.";
- **(correção da revisão, bug #2)** se algo **estourar** no meio do lote
  (portão com defeito, banco de log travado), o `except` responde pelas
  chamadas que ficaram sem resposta antes de deixar o erro subir. Antes, o
  histórico ficava quebrado e **toda** mensagem seguinte da conversa levava
  400 até o Limpar.

```python
except Exception as e:
    if pedidas:
        falha = {"erro": ERRO_NO_LOTE.format(erro=e)}
        cerebro.anotar_resultados(
            historico,
            resultados + [(c, falha, True) for c in pedidas[len(resultados):]],
        )
    ...
    raise
```

(`pedidas[len(resultados):]` funciona porque as respostas seguem a ordem
dos pedidos: as que faltam são sempre as do fim.)

**Teste:** `tests/test_loop.py` (21 testes). Todos usam o `MotorRoteiro`,
que confere a cada ida se a API de verdade aceitaria o histórico.

### 13. `ive/sessao.py` (novo) — a conversa no servidor

**O que é.** Uma `Sessao` é uma conversa: um motor, uma `Tarefa` e uma
lista de eventos.

- **Estados:** `pronta` → `rodando` → (`esperando_voce`) → `pronta`; e
  `encerrada`, que é para sempre.
- **Eventos** numerados (`n` é a posição na lista). É isso que deixa o
  navegador reconectar sem perder nem repetir evento.
- **Uma thread por turno.** O servidor responde 202 na hora, e a IVE
  trabalha em segundo plano.
- **A espera pela pessoa** (`_perguntar`) dorme num `threading.Condition`
  até chegar resposta, PARAR ou encerrar. Não tem prazo, porque a pessoa
  pode ir tomar um café.
- `_portao`:
  - uma ferramenta `mundo` que está no `permitir` passa direto;
  - o resto vira evento `pergunta` e espera.
- `parar()` puxa os dois freios (o do loop e o do Excel) e responde
  "não" à pergunta pendente.
- `mandar()` é **o único lugar que solta os freios** (correção #1).
- `anexar(nome, dados)`:
  - fica só o nome (`..\..\x.pdf` vira `x.pdf`);
  - extensão fora da lista dá 415;
  - caractere proibido no Windows (`<>:"|?*`) dá 400;
  - grande demais dá 413;
  - o arquivo é gravado em `dados/anexos/<sessão>/`.

  O próximo `mandar` avisa o modelo dos anexos.

**Teste:** `tests/test_sessao.py` (31 testes, com thread de verdade e prazo
em toda espera).

### 14. `ive/servidor.py` — as rotas da sessão

| Rota | Faz | Códigos |
|---|---|---|
| `POST /sessoes` | abre conversa | 201, 503 (motor fora) |
| `POST /sessoes/{id}/mensagens` | manda texto | 202, 400 (vazio), 409 (ocupada) |
| `GET /sessoes/{id}/eventos` | SSE ao vivo | 200, 400 (Last-Event-ID torto) |
| `POST /sessoes/{id}/respostas` | responde pergunta | 204, 409, 400 |
| `POST /sessoes/{id}/parar` | PARAR | 204 |
| `POST /sessoes/{id}/anexos` | sobe arquivo | 201, 413, 415, 400 |
| `DELETE /sessoes/{id}` | encerra | 204 |

Toda rota com `{id}` dá 404 se a sessão não existe.

**SSE**
- Cada evento sai como `id: n` + `data: json`. Ao reconectar, o navegador
  manda `Last-Event-ID` e recebe do `n+1` em diante.
- Um `: ping` a cada 15 s mantém a conexão viva no proxy do Vite.

**Teste:** os 19 testes novos em `test_servidor.py`.

### 15. `main.py`

O CLI passa `decidir_plano=aprovacao.plano_no_terminal`, e a lista de
ferramentas mostra o efeito de cada uma.

### 16. `README.md`

O princípio 3 vira **"Lembra da conversa, escreve só o que foi aprovado, e
grava tudo."**, com link para o spec.

### 17. Testes

| Arquivo | O que prova |
|---|---|
| `tests/conftest.py` (novo) | `MotorRoteiro` (o Claude de mentira que valida o histórico como a API), ferramentas falsas `_teste_rascunho`/`_teste_mundo`, fixtures `roteiro` e `dados_tmp` |
| `test_ferramentas.py` | níveis de efeito, a ferramenta do Excel, a chave do arquivo e o freio na abertura |
| `test_plano.py` (novo) | ler, cobrir e classificar |
| `test_aprovacao.py` | o portão com tipo e passo; os aprovadores de plano |
| `test_logdb.py` (novo) | a tabela de decisões |
| `test_motores.py` | `anotar_pedido` |
| `test_loop.py` (novo) | turnos, contrato, PARAR no meio do lote e erro interno no meio do lote |
| `test_sessao.py` (novo) | estados, perguntas, PARAR, encerrar com pergunta pendente, anexos e o freio solto pelo `mandar` |
| `test_servidor.py` | as rotas, o SSE e a reconexão |

Nenhum teste chama a API, abre o Excel ou escreve no `dados/` de verdade.
O `test_endereco_fora_do_formato_recusado` usava o `dados/` real e ia ficar
vermelho depois da Tarefa 10. Agora usa uma pasta descartável.

### 18. Interface

**`ui/src/api.ts`**
- Tipos novos: `Plano`, `Passo`, `Pergunta`, `Evento`, `EstadoSessao`.
- Funções novas:
  - `criarSessao` (manda o `permitir` com as ações no mundo já liberadas);
  - `mandarMensagem`, `responder`, `pararSessao`;
  - `encerrarSessao`, com `keepalive`, para sair mesmo com a aba fechando;
  - `anexar`, com `FormData`, deixando o `Content-Type` com o navegador;
  - `ouvirSessao`: um `EventSource` que fecha sozinho quando a sessão volta
    a `pronta` ou é encerrada.

**`ui/src/Plano.tsx` (novo)**
- `CartaoPlano` mostra o que a IVE entendeu, os passos (com ferramenta,
  arquivo e faixa), o tamanho, os limites e o "Preciso de você". Os botões
  são **Aprovar e acompanhar**, **Aprovar passo a passo** e **Recusar**
  (pede o motivo).
- `CartaoPergunta` mostra "Próximo passo", "Fora do plano" ou "Ação no
  mundo", com Aprovar e Recusar.
- Os botões somem no clique e **voltam se a resposta não chegar**
  (correção da revisão; antes a pergunta ficava pendurada).

**`ui/src/App.tsx`**
- A sessão nasce no primeiro envio ou no primeiro anexo (`garantirSessao`).
- `aoEvento` é um `switch` sobre o tipo de evento:
  - a `trilha` alimenta o balão "em andamento";
  - o `plano` vira cartão, e a pergunta do plano vira os botões desse
    cartão;
  - a `resposta` vira o balão da IVE.
- Enquanto a IVE trabalha, o botão de enviar vira **■ Parar**.
- O clipe sobe arquivos e mostra as etiquetas com os nomes. Elas somem
  quando a mensagem sai.
- Trocar de cérebro encerra a sessão e avisa.
- **Correções da revisão:**
  - `naSessao(...)`: se o servidor esqueceu a sessão (reiniciou, e o
    `--reload` faz isso a cada arquivo salvo), avisa e tenta **uma** vez
    numa conversa nova, em vez de travar em 404 até o Limpar;
  - no `pagehide` (fechar a aba ou recarregar), manda o DELETE da sessão.
    Antes, um turno automático continuava escrevendo no rascunho sem
    ninguém para apertar PARAR.

**`ui/src/estilo.css`**: o balão em andamento com a trilha, os cartões
(borda e fundo em tom de roxo para plano e passo, laranja para "fora do
plano" e ação no mundo), o botão Parar e as etiquetas de anexo. Tudo com
as variáveis que o tema já tinha.

**Prova na tela** (sem gastar token):
- recarregar a página mandou `DELETE` da sessão (204);
- com a API reiniciada, o anexo recebeu 404, apareceu o aviso, nasceu
  uma sessão nova e o anexo entrou (201).

Os cartões só aparecem com um plano de verdade, então vão ser vistos na
Tarefa 10.

### 19. `docs/superpowers/`

O spec, o plano e este guia. Nenhum deles foi commitado ainda.

---

## O que a revisão achou

O revisor (modelo opus, contexto novo) checou os 5 pontos de atenção do
plano um por um. Todos estão cobertos. Achados:

| # | Achado | O que fiz |
|---|---|---|
| 1 | PARAR durante a abertura do Excel era apagado | **corrigido** (`excel.liberar` + `Sessao.mandar`), teste vermelho → verde |
| 2 | erro interno no lote quebrava a conversa para sempre (400) | **corrigido** no `except` do loop, teste vermelho → verde |
| 3 | servidor reiniciado = conversa travada em 404 | **corrigido** (`naSessao`), provado no navegador |
| 5 | botões do cartão somem mesmo se a resposta falha | **corrigido** (`AoResponder` devolve se chegou); prova na Tarefa 10 |
| 6 | sessão órfã ao fechar a aba continua escrevendo | **corrigido** (`pagehide` + `keepalive`), provado no navegador |
| 7 | teste do Excel ia ficar vermelho depois da Tarefa 10 | **corrigido** (pasta descartável) |

### Pendências menores (anotadas, não corrigidas)

- **#4** Duas sessões ao mesmo tempo, se a pessoa apertar Enter enquanto um
  anexo ainda está criando a sessão.
- **#8** O `casefold` junta `Straße.xlsx` e `strasse.xlsx` na mesma chave.
- **#9** Um passo com faixa cobre uma chamada sem endereço nenhum. Hoje
  não faz mal, porque o Excel recusa lote vazio.
- **#10** O plano é cortado em 4000 caracteres no log, e a escrita livre
  não grava qual passo a cobriu.
- **#11** Só o prompt de sistema vai em cache, então sessões longas ficam
  caras.
- **#12** Um nome de anexo longo demais (mais de 255 caracteres) dá 500.
- **#13** A recusa de rascunho diz "altera o mundo" para o modelo.
- **#14** Entrar no modo voz durante uma pergunta esconde a pergunta e o
  Parar.

### Pontos que o revisor deixou para você decidir

- **O contrato dura além do turno** ("até o próximo plano", como está no
  spec). Um turno posterior pode reescrever, sem perguntar, células já
  aprovadas. Mantive como está no spec.
- **`buscar_musica` está marcada como leitura**, mas manda ao Spotify um
  texto que o modelo escolhe. Isso é anterior a este branch e fica para a
  fase do porteiro.

---

## Decisões que tomei por você

Cada uma com o custo, se eu estiver errado.

**Montagem**
- Você commita, eu não. → A revisão leu o diff inteiro, não tarefa por
  tarefa.
- **Criei o ramo `fase-1-sessao` sem perguntar** (o plano pedia o teu sim).
  → Se não quiser, `git branch -m` para renomear ou volte para o `main`.

**Excel e chave de arquivo**
- `testa_excel.py` e `dados/teste_ao_vivo.xlsx` **não foram apagados**
  (o .xlsx não está no git; apagar seria permanente). → Dois arquivos
  sobrando, para você decidir.
- `_alvo` tolera item que não é dicionário (vira endereço vazio, que cai
  fora do plano).
- *(Revogada pela revisão)* "o freio do Excel solto dentro da ferramenta
  tem efeito igual". Não tinha: era o bug #1.
- O freio do Excel continua um por processo (uma pessoa, uma aba, um
  Excel). → Duas sessões escrevendo ao mesmo tempo se freiam juntas.

**Plano**
- Em `mundo`, o passo é achado só pela ferramenta. → No pior caso a
  pergunta mostra o passo errado; nunca libera nada.
- Um modo desconhecido vale como passo a passo. → Uma pergunta a mais.
- A faixa só é validada em passo de rascunho. A faixa sai em maiúsculas.
- Um plano "aprovado" com modo inexistente vale como recusa. → Uma
  reaprovação.

**Testes e portão**
- `test_aprovacao.py` importa `ive.tools`, porque um teste só passava
  quando outro arquivo carregava o cardápio antes.
- Editei `aprovacao.py` pelo editor, sem script, para não contornar o teu
  hook.

**Loop**
- Uma resposta cortada ou recusada não entra no histórico. → O modelo não
  vê o trecho cortado no turno seguinte.
- A resposta final só entra no histórico se não for vazia (assistente vazio
  dá 400).
- As chamadas paradas pelo PARAR também vão para o log. → Linhas a mais.
- `Tarefa.turno` não solta o freio; quem solta é a sessão.
- Mais um teste do prompt, e o docstring do `aprovacao.py` atualizado.

**Sessão e servidor**
- Mandar mensagem numa sessão encerrada dá 409.
- Anexo com `<>:"|?*` dá 400 (`x.pdf:y.pdf` gravaria num fluxo escondido do
  NTFS).
- Anexo sem extensão ou com nome vazio dá 415. → Código HTTP discutível.
- Uma pergunta que não é de plano leva `plano: None`, porque o plano já foi
  para a tela antes.
- A espera da pergunta não tem prazo. → Uma sessão abandonada segura uma
  thread (agora menos, com o DELETE no `pagehide`).
- `Last-Event-ID` que não é número dá 400.
- O anexo por HTTP lê no máximo limite+1 bytes da memória. (O revisor
  lembrou que o Starlette já grava o upload inteiro em arquivo temporário
  antes; o limite protege a memória, não o disco.)

**Interface**
- `findLastIndex` trocado por `map().lastIndexOf(true)`, para não mexer no
  `tsconfig`.
- Trocar de cérebro encerra a conversa, com aviso.
- Os cartões ganharam a prop `decisao`.
- O clipe fica desligado enquanto a IVE trabalha.
- A interface não tem testes automáticos. → As correções de UI foram
  provadas no navegador; uma regressão só aparece na mão.
- `ui/tsconfig.tsbuildinfo` muda a cada build e está no git. → Sugiro não
  commitar: `git restore ui/tsconfig.tsbuildinfo`.

---

## Mensagens de commit

No padrão dos teus outros projetos: uma linha, `(tag) Descrição.`, um
commit por arquivo, nesta ordem. Os commits do meio podem não passar nos
testes sozinhos (o `loop.py` precisa do `plano.py`); o último deixa tudo
verde. Os avisos `LF will be replaced by CRLF` são normais no Windows.

```powershell
git add ive/registry.py; git commit -m "(update) Alteração do registry para três níveis de efeito (leitura, rascunho, mundo) e alvo nas ferramentas de rascunho."
git add ive/tools/spotify.py; git commit -m "(update) Alteração de tocar_musica para efeito mundo, que pergunta sempre."
git add ive/seguranca.py; git commit -m "(add) Adição de chave_de_arquivo. O mesmo arquivo escrito de jeitos diferentes conta como um só."
git add ive/config.py; git commit -m "(update) Alteração do prompt para planejar e lembrar da conversa. Adição do ritmo do Excel e do limite de anexo."
git add requirements.txt; git commit -m "(add) Adição do xlwings para escrever no Excel aberto."
git add ive/tools/excel.py; git commit -m "(add) Adição da ferramenta escrever_celulas. Escreve no rascunho célula por célula, sem salvar, e respeita o PARAR."
git add ive/tools/__init__.py; git commit -m "(add) Adição do excel ao cardápio de ferramentas."
git add ive/plano.py; git commit -m "(add) Adição do plano como contrato. Valida o plano e decide quais escritas ele cobre."
git add ive/aprovacao.py; git commit -m "(update) Alteração do portão para perguntas de passo, fora do plano e mundo. Adição dos aprovadores de plano."
git add ive/logdb.py; git commit -m "(add) Adição da tabela de decisões e da coluna de sessão no log."
git add ive/motores/base.py; git commit -m "(add) Adição de anotar_pedido ao contrato do motor."
git add ive/motores/nuvem.py; git commit -m "(add) Adição de anotar_pedido no motor da nuvem, sem duas falas da pessoa seguidas."
git add ive/motores/local.py; git commit -m "(add) Adição de anotar_pedido no motor local."
git add ive/loop.py; git commit -m "(update) Alteração do loop para a classe Tarefa, que guarda histórico e plano entre turnos. Todo pedido de ferramenta ganha resposta, mesmo com PARAR ou erro."
git add ive/sessao.py; git commit -m "(add) Adição da sessão. Conversa em segundo plano com eventos, perguntas, PARAR e anexos."
git add ive/servidor.py; git commit -m "(add) Adição das rotas de sessão e dos eventos ao vivo por SSE."
git add main.py; git commit -m "(update) Alteração do terminal para perguntar pelo plano e mostrar o efeito das ferramentas."
git add README.md; git commit -m "(update) Alteração do princípio 3. A IVE lembra da conversa e escreve só o que foi aprovado."
git add tests/conftest.py; git commit -m "(test add) Adição do motor de roteiro e das ferramentas falsas para os testes."
git add tests/test_ferramentas.py; git commit -m "(test update) Adição dos testes de efeito e da ferramenta do Excel."
git add tests/test_plano.py; git commit -m "(test add) Adição dos testes do plano."
git add tests/test_aprovacao.py; git commit -m "(test update) Adição dos testes do portão com tipo de pergunta e dos aprovadores de plano."
git add tests/test_logdb.py; git commit -m "(test add) Adição dos testes da tabela de decisões."
git add tests/test_motores.py; git commit -m "(test update) Adição dos testes de anotar_pedido."
git add tests/test_loop.py; git commit -m "(test add) Adição dos testes do loop. Turnos, contrato, PARAR e erro no meio do lote."
git add tests/test_sessao.py; git commit -m "(test add) Adição dos testes da sessão."
git add tests/test_servidor.py; git commit -m "(test update) Adição dos testes das rotas de sessão e da reconexão do SSE."
git add ui/src/api.ts; git commit -m "(add) Adição das chamadas de sessão no cliente. Mensagens, eventos, respostas e anexos."
git add ui/src/Plano.tsx; git commit -m "(add) Adição dos cartões de plano e de pergunta."
git add ui/src/App.tsx; git commit -m "(update) Alteração da tela para conversa por sessão. Adição da trilha ao vivo, do botão Parar e dos anexos."
git add ui/src/estilo.css; git commit -m "(add) Adição do estilo dos cartões, da trilha, do Parar e dos anexos."
git add docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md; git commit -m "(docs add) Adição do desenho da adaptação da IVE."
git add docs/superpowers/plans/2026-12-10-fase-1-sessao.md; git commit -m "(docs add) Adição do plano da fase 1."
git add docs/superpowers/entregas/2026-12-10-fase-1-sessao.md; git commit -m "(docs add) Adição do guia de leitura da fase 1."
```
