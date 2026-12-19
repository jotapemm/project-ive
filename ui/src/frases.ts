/**
 * As frases da IVE: as boas-vindas, e o que cada voz diz ao ser testada.
 *
 * ESTE É O ARQUIVO PRA MEXER. Não precisa entender React nem procurar no
 * meio do JSX: mude o texto aqui e recarregue a página.
 *
 * O botão "ouvir uma amostra" fala exatamente o que estiver escrito aqui
 * para a voz selecionada — nada de rodízio, nada de frase surpresa.
 */

import type { Pergunta } from "./api";
import type { Expressao } from "./cara";

/**
 * Chave = nome do modelo.
 *
 * Voz SEM entrada aqui fala a GENERICA — e e isso que permite comparar:
 * percorrendo o seletor, todas dizem exatamente a mesma frase, e a unica
 * variavel que sobra e o timbre. Se voce quiser comparar o Faber junto,
 * comente a linha dele aqui embaixo.
 */
export const APRESENTACAO: Record<string, string> = {
  "pt_BR-faber-medium": "Faala tcheeeê! Como eu posso te ajudá?",
};

/**
 * A frase de teste padrao. Mude AQUI para trocar a que voce ouve ao
 * comparar as vozes — ela tem pergunta, numero e nasalizacao de proposito:
 * "nao" e "entao" sao justamente onde as vozes de outro idioma tropecam.
 */
export const GENERICA =
  "Oiee, como eu posso te ajudá hoje?";

/** A frase de apresentação da voz — sempre a mesma, por escolha. */
export function amostra(voz: string): string {
  return APRESENTACAO[voz] ?? GENERICA;
}

/* --- em que pé ela está ------------------------------------------------ */

/** O que aparece ao lado do rosto. Vazio = nada a dizer. */
export const ESTADO: Record<Expressao, string> = {
  pronta: "",
  falando: "",
  ouvindo: "Ouvindo",
  pensando: "Pensando",
  focada: "Trabalhando",
  tuavez: "Sua vez",
  seria: "Parei: isso não estava no plano",
  preocupada: "Não deu certo",
  feliz: "Prontinho",
  piscadinha: "Deixa comigo",
  cochilando: "É só chamar",
};

/**
 * O que ela está fazendo, por ferramenta. Na língua do escritório: o nome da
 * função só aparece no modo avançado.
 */
const FAZENDO: Record<string, string> = {
  listar_arquivos: "Olhando os arquivos",
  ler_planilha: "Lendo a planilha",
  inspecionar_coluna: "Conferindo a coluna",
  filtrar_planilha: "Filtrando a planilha",
  extrair_texto_pdf: "Lendo o PDF",
  extrair_cnpj_do_pdf: "Procurando o CNPJ no PDF",
  preparar_envios: "Montando a tabela de envios",
  criar_rascunhos: "Criando os rascunhos no Outlook",
  consultar_historico: "Procurando nas conversas antigas",
  escrever_celulas: "Escrevendo na planilha",
  buscar_musica: "Procurando a música",
  tocar_musica: "Colocando a música",
};
export const nomeDaFerramenta = (nome: string): string =>
  FAZENDO[nome] ?? nome.replaceAll("_", " ").replace(/^./, (l) => l.toUpperCase());

/**
 * O que ela FALA, na conversa por voz, quando para e espera a pessoa. Sempre
 * manda olhar a tela: falar "sim" não aprova nada.
 */
export function falaDaPergunta(categoria: Pergunta["categoria"], entendimento = ""): string {
  switch (categoria) {
    case "plano": return `Montei um plano. ${entendimento} Dá uma olhada na tela e aprova se estiver certo.`;
    case "passo": return "Posso dar o próximo passo? Responde na tela.";
    case "fora_do_plano": return "Parei. Isso não estava no plano. Olha na tela antes de eu seguir.";
    case "mundo": return "Preciso do seu sim para isso. Responde na tela.";
  }
}

/* --- boas-vindas ------------------------------------------------------ */

/** "Bom dia" é das 5 ao meio-dia: às 2 da manhã ainda é noite pra quem virou. */
function periodo(hora: number): string {
  if (hora >= 5 && hora < 12) return "Bom dia";
  return hora >= 12 && hora < 18 ? "Boa tarde" : "Boa noite";
}

/**
 * As saudações de uma conversa nova. Para trocar ou somar uma, mexa na lista.
 * Cada linha tem as duas formas, porque sem o nome a vírgula sobraria.
 */
export function saudacoes(nome: string, agora = new Date()): string[] {
  const oi = periodo(agora.getHours());
  const n = nome.trim().split(/\s+/)[0];
  return n
    ? [
        `${oi}, ${n}.`,
        `Por onde a gente começa, ${n}?`,
        `${n}, o que manda para hoje?`,
        `Bom te ver, ${n}.`,
        `Pode mandar, ${n}.`,
      ]
    : [`${oi}.`, "Por onde a gente começa?", "O que manda para hoje?", "Bom te ver.", "Pode mandar."];
}

let ultima = -1;

/** Uma delas, sorteada, sem repetir a da conversa anterior. */
export function saudacao(nome: string, agora = new Date()): string {
  const lista = saudacoes(nome, agora);
  let i = Math.floor(Math.random() * lista.length);
  if (i === ultima) i = (i + 1) % lista.length;
  ultima = i;
  return lista[i];
}
