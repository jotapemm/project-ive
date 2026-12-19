# A visita: mostrar a iVE em 5 minutos

O escritório é inventado. Treze clientes, com um problema de cada tipo plantado.

## Antes de sair de casa

- [ ] `npm run atalho-demonstracao --prefix app` criou o atalho **iVE demonstracao**.
- [ ] Aberta por ele, a palavra **demonstração** aparece ao lado da marca. Sem ela, é a
      iVE de verdade, com os clientes de verdade: feche.
- [ ] O modelo responde. Na setinha da caixa, escolha um e faça o pedido da rotina uma vez.
      O Claude precisa de `ANTHROPIC_API_KEY` no `.env` e de internet (leve o celular
      para rotear). O modelo local não precisa de nenhum dos dois, e é lento sem placa de vídeo.
- [ ] Feche e abra de novo na hora da visita: a rotina é sempre a do mês.

## O roteiro

| | O que fazer | O que dizer |
|---|---|---|
| 1 | Nada. Pergunte. | *"O que mais te toma tempo todo mês?"* Anote a resposta com as palavras da pessoa. |
| 2 | Mostre a pasta `demonstracao/BOLETOS` e a planilha. | *"Todo mês alguém confere isto aqui, um por um."* |
| 3 | Clique em **Compensação** e envie. | *"Ela está abrindo cada PDF e comparando com a planilha."* |
| 4 | Aponte o **Restaurante Sabor da Serra**. | *"Planilha 1.180, boleto 1.810. Trocaram dois números. Isso ia para o cliente."* |
| 5 | Aponte o **Pet Shop**: está pronto. | *"Este boleto foi salvo na pasta do vizinho. Ela achou pelo CNPJ, não pela pasta."* |
| 6 | Volte à resposta do passo 1. | *"E o seu caso, como é hoje?"* |

Sobrou tempo: anexe `demonstracao/dados/conversa com a Marina.txt` e peça *"resume isso
e me diz o que ficou pendente"*. São três pedidos na mesma conversa, e um deles tem prazo.

## O que está plantado

| Cliente | O que a iVE diz |
|---|---|
| Restaurante Sabor da Serra | valor diferente: 1.180,00 na planilha, 1.810,00 no boleto |
| Floricultura Jardim Azul | vencimento diferente: dia 20 na planilha, dia 15 no boleto |
| Academia Corpo em Dia | sem e-mail na planilha |
| Gráfica Ponto Final | sem boleto na pasta |
| Transportadora Vale Verde | dois boletos do mesmo mês |
| Papelaria Dois Pontos | boleto escaneado, sem linha para ler |
| Salão Espelho Meu | paga por PIX, não é problema |
| Sorveteria Polo Norte | tem boleto e não está na planilha: é ex-cliente |
| Pet Shop Focinho Feliz | pronto, mesmo com o boleto na pasta errada |

## As perguntas que vão fazer

- **"Ela manda o e-mail sozinha?"** Hoje não. Ela confere e aponta, e quem envia é a pessoa.
- **"Meus dados vão para onde?"** Planilha e boletos são lidos no próprio computador. Com o
  Claude, o pedido e o que ela leu para responder vão para a Anthropic. Com o modelo local,
  nada sai do PC.
- **"Funciona com a minha planilha?"** A de vocês precisa ser configurada uma vez: onde ela
  fica e o nome das colunas. É esse o trabalho da iPEX.
- **"Quanto custa?"** Não invente na hora. *"Deixa eu entender o seu caso e te mando."*

## Refazer o escritório

`python -m ive.demonstracao`. Ele também se refaz sozinho a cada abertura. Tudo fica em
`demonstracao/`, fora do git, e pode ser apagado à vontade.
