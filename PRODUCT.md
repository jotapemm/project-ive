# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A interface é web — React/Vite em `ui/` — e passa a morar num app de
Windows feito em Electron: uma ilha flutuante no topo da tela e uma janela
grande. A casca pode virar Tauri no futuro sem refazer a interface.)

## Users

- **Gente de escritório contábil**, não técnica — como o financeiro que manda
  dezenas de boletos por mês. Passa o dia em Outlook, Excel e pastas do
  servidor, e chama a IVE pela ilha no topo sem largar o que está fazendo.
- **Quem monta e acompanha as automações** (o dono do produto e gente
  técnica): quer ver o terminal e o mapa de execução.
- Os dois usam o mesmo app, **por perfil**: simples para o escritório, com um
  modo avançado que mostra terminal e mapa.

## Product Purpose

A IVE é um agente de escritório: lê planilhas, PDFs e pastas, monta tabelas
de conferência, preenche planilhas e prepara envios — sempre propondo um plano
antes de mexer em qualquer coisa, e aprendendo o jeito de cada empresa.
Sucesso é a pessoa entregar o trabalho repetitivo do mês em minutos, com a
conferência feita, sem ter medo de a IVE fazer algo que ela não aprovou.

## Positioning

Roda com modelo local (Ollama), de graça e sem mandar dado de cliente para
fora. O plano é um contrato: escrita fora do plano aprovado para e pergunta.
Quem lê planilha e boleto é código, não o modelo — o modelo só entende o
pedido. Cada empresa tem seu cardápio de rotinas configurado.

## Operating Context

Windows, Outlook clássico, Excel, PDFs de boleto e protocolo, pastas num
servidor de rede, planilhas de controle mensais. O trabalho tem ritmo de mês
(competência, vencimento). Muita gente no mesmo escritório, PCs comuns.

## Capabilities and Constraints

- Sessão com plano aprovado, modos "Acompanhar" e "Passo a passo", PARAR.
- Excel ao vivo numa cópia que a IVE nunca salva; pastas do servidor só leitura.
- Memória: histórico consultável e receitas aprendidas de planos aprovados.
- Tabela de envios do financeiro (etapa 1); rascunhos no Outlook a seguir.
- Voz: falar e ouvir.
- Restrição: tudo tem de funcionar com o modelo local, lento em CPU (1 a 5
  minutos por tarefa) — a interface precisa mostrar progresso de verdade.
- Em aberto: quais "conexões" entram (WhatsApp, e-mail, celular) e em que ordem.

## Brand Commitments

- **A identidade é a da iPEX** (manual `MARCA.md`, no site da iPEX): fundo
  `#050509`, painéis `#0b0b12`, texto `#f2f2f7`, Archivo e JetBrains Mono,
  cantos retos nos sinais. **O roxo `#8257f5` é a única cor da marca.** Verde,
  amarelo e vermelho só como quadradinho de situação na conferência.
- Nome **IVE**, escrito **"ive" em minúsculo** com o desenho de letras que já
  existe (`ui/src/Marca.tsx`) e o pingo quadrado roxo.
- **A IVE é feminina** e tem um rosto: círculo, dois olhos em pé, um cílio para
  fora e marquinhas de bochecha. **Branca no dia a dia; roxa só quando espera
  pela pessoa.** Fofa e descontraída, mas proativa, inteligente e focada.
- O **fundo em ondas de caracteres** (`ui/src/Ondas.tsx`, `mar.ts`) continua.
- A palavra "iPEX" quase não aparece, como a Anthropic no Claude Desktop.

## Evidence on Hand

Não há clientes, depoimentos nem números publicáveis ainda. O primeiro caso
real (financeiro de um escritório contábil) está em teste, sem dados que possam
aparecer em tela de demonstração.

## Product Principles

1. Nada mexe no mundo sem um plano que a pessoa entendeu e aprovou.
2. Falar a língua do escritório, não a do sistema.
3. Mostrar o que está acontecendo enquanto o modelo local pensa.
4. O mesmo produto serve o escritório e quem monta as automações, por perfil.
5. Dado de cliente não sai da máquina.
