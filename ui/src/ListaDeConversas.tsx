/** Na barra: as rotinas da empresa e as conversas, da mais nova para a mais velha. */

import type { ConversaNaLista, Rotina } from "./api";

function quando(iso: string, hoje = new Date()): string {
  const dias = Math.round((new Date(hoje.toDateString()).getTime() - new Date(new Date(iso).toDateString()).getTime()) / 864e5);
  return dias <= 0 ? "Hoje" : dias === 1 ? "Ontem" : dias < 7 ? "Nesta semana" : "Antes";
}

export function ListaDeConversas({ rotinas, conversas, atual, vendo, aoEscolher, aoPedir }: {
  rotinas: Rotina[];
  conversas: ConversaNaLista[];
  /** A conversa aberta no servidor agora, se houver uma. */
  atual: string | null;
  /** A que está na tela: a de agora, ou uma antiga. */
  vendo: string | null;
  aoEscolher: (sessao: string) => void;
  aoPedir: (pedido: string) => void;
}) {
  const grupos = new Map<string, ConversaNaLista[]>();
  for (const c of conversas) {
    const g = quando(c.quando);
    grupos.set(g, [...(grupos.get(g) ?? []), c]);
  }
  return (
    <div className="rolagem">
      {rotinas.length > 0 && (
        <section>
          <h2>Rotinas</h2>
          {rotinas.map((r) => (
            <button key={r.nome} className="item" onClick={() => aoPedir(r.pedido)} title={`Escreve na caixa: ${r.pedido}`}>
              {r.titulo}
            </button>
          ))}
        </section>
      )}
      {[...grupos].map(([nome, lista]) => (
        <section key={nome}>
          <h2>{nome}</h2>
          {lista.map((c) => (
            <button
              key={c.sessao} className={`item ${c.sessao === atual ? "viva" : ""}`}
              aria-current={c.sessao === vendo} title={c.titulo} onClick={() => aoEscolher(c.sessao)}
            >
              {c.titulo}
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
