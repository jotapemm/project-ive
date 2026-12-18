# App de Windows, etapa 5: as conexões — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** a pessoa vê, numa lista, o que a iVE alcança neste computador e o que fazer com o que falta. E o VoiceStudio, aberto, empresta a voz dele.

**Architecture:** `ive/conexoes.py` confere cada coisa numa thread, com prazo curto, e devolve uma frase pronta. `ive/voicestudio.py` é o terceiro motor de fala, atrás da mesma `fala.sintetizar()`. O microfone quem confere é a tela, que é quem pede a permissão.

**Spec:** [2026-12-18-app-windows-design.md](../specs/2026-12-18-app-windows-design.md), seção "Conexões".

## Global Constraints

- Conferir nunca abre programa, nem lê conteúdo de planilha, e-mail ou boleto.
- Pasta de rede desligada não trava a tela: cada conferência tem prazo.
- O texto falado não sai deste computador: o VoiceStudio só vale em endereço local.
- A voz do VoiceStudio nunca é escolhida sozinha, e a tela avisa da licença.
- Fechou o VoiceStudio, ela volta para a própria voz, sem erro.

## Review Focus

1. Servidor de arquivos desligado: a lista responde, e conferir de novo várias vezes não acumula threads presas.
2. Outro programa na porta 3900: não vira voz nem erro.
3. Só o Outlook novo instalado: diz que precisa do clássico.
4. Rotina com caminho errado: diz qual rotina e o que não achou.

### Tarefas

- [x] 1. `ive/voicestudio.py` e `ive/fala.py`, com servidor de mentira nos testes
- [x] 2. `ive/conexoes.py` e `GET /conexoes`
- [x] 3. A lista na barra, e o aviso de licença nos ajustes de voz
- [x] 4. Conferir no app, e o pedido da rotina com o Ollama de verdade. Achou dois defeitos, corrigidos aqui:
  a tabela de 60 clientes não cabia no modelo (agora ele recebe os totais e as primeiras linhas), e ele não sabia que dia é hoje
