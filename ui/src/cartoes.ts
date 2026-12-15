/**
 * A decisão escrita nos cartões de plano e de pergunta.
 *
 * O servidor numera as perguntas do 1 em CADA conversa, e a tela pode ter
 * cartões de mais de uma (trocou de modelo, o servidor reiniciou). Por isso
 * número sozinho não identifica um cartão.
 */

type ComCartao = { tipo: string; pergunta?: { id: number }; decisao?: string };

/** Põe a decisão no cartão mais recente que guarda a pergunta `id`. */
export function decidir<M extends ComCartao>(
  lista: M[], id: number, decisao: string, sobrescrever: boolean,
): M[] {
  const alvo = lista.map((m) => m.pergunta?.id).lastIndexOf(id);
  return lista.map((m, i) =>
    i === alvo && (sobrescrever || !m.decisao) ? { ...m, decisao } : m,
  );
}

/**
 * A conversa se foi: fecha os cartões que ainda esperavam. Um botão de
 * Aprovar esquecido na tela aprovaria o plano da conversa SEGUINTE.
 */
export function semEfeito<M extends ComCartao>(lista: M[]): M[] {
  return lista.map((m) =>
    m.pergunta && !m.decisao
      ? { ...m, decisao: "Sem efeito: esta conversa já não existe no servidor." }
      : m,
  );
}
