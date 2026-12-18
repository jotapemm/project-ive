# Envios do financeiro — desenho curto

Aprovado pelo dono em 18/12/2026.

## Por quê

O financeiro de um escritório contábil manda todo mês dezenas de e-mails iguais: o boleto de
honorários de cada cliente, com valor, vencimento e competência trocados. A pessoa procura
o boleto na pasta do servidor, confere com a planilha e monta o e-mail à mão. É o
primeiro trabalho real que a IVE resolve, e a base para vendê-la a outros escritórios.

## O que entra agora (etapa 1): a tabela

A pessoa pede "prepara a compensação de dezembro". A IVE devolve, por cliente da aba do
mês: e-mail, boleto achado, valor, vencimento e a situação — pronto ou o motivo de não
estar.

Situações: `pronto`, `pix`, `sem_email`, `sem_boleto`, `boleto_ilegivel`,
`valor_diferente`, `vencimento_diferente`, `boleto_repetido`. Boleto do mês que não
casa com ninguém da planilha aparece à parte, em `boletos_sem_cliente`.

## Regras

- **Só leitura** nas pastas do servidor e na planilha. Nada é movido nem gravado lá.
- **O boleto é achado pelo código no nome** (`HC122026`): a pasta do mês não tem ano.
- **Quem confirma o cliente é o CNPJ dentro do PDF**, comparado com o da planilha. O
  nome da pasta muda de mês para mês e não serve de prova.
- **Valor e vencimento vêm da linha digitável** (padrão FEBRABAN: fator de vencimento
  e valor nos 14 últimos dígitos). Se não baterem com a planilha, o cliente fica marcado.
- **Quem lê é código, não o modelo.** O modelo só escolhe a rotina e a competência.
- **O modelo não escolhe caminho.** Pastas, aba e colunas vêm da configuração da
  empresa (`empresa/envios.json`, fora do git, com um exemplo versionado).

## Fora desta etapa

Rascunhos no Outlook (etapa 2), honorários contábeis com e-mail tirado dos enviados
(etapa 3), envio direto (só depois de alguns meses sem erro).

## Abordagens consideradas

1. **Código lê tudo, modelo só pede** (escolhida): rápido, de graça e igual com qualquer motor.
2. Modelo lê planilha e PDFs com as ferramentas que já existem: lento no qwen, e erra
   valor e casamento.
3. Automação separada, fora da IVE: resolve só a UP e não vira produto.
