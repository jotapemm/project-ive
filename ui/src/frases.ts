/**
 * As frases da IVE: as boas-vindas, e o que cada voz diz ao ser testada.
 *
 * ESTE É O ARQUIVO PRA MEXER. Não precisa entender React nem procurar no
 * meio do JSX: mude o texto aqui e recarregue a página.
 *
 * O botão "ouvir uma amostra" fala exatamente o que estiver escrito aqui
 * para a voz selecionada — nada de rodízio, nada de frase surpresa.
 */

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
