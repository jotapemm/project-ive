/**
 * O terminal: o que a IVE fez, linha por linha, com a hora. Não aceita comando.
 */

import { useEffect, useRef } from "react";
import type { LinhaDoTerminal } from "./conversa";

const MARCA: Record<LinhaDoTerminal["tipo"], string> = {
  pedido: ">", chamada: "→", nota: " ", decisao: "✓", erro: "✗", resposta: "<",
};
const relogio = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function Terminal({ linhas }: { linhas: LinhaDoTerminal[] }) {
  const caixa = useRef<HTMLDivElement>(null);
  // Acompanha o fim, a não ser que a pessoa tenha subido para reler.
  const noFim = useRef(true);
  useEffect(() => {
    const el = caixa.current!;
    if (noFim.current) el.scrollTop = el.scrollHeight;
  }, [linhas.length]);

  return (
    <div
      ref={caixa} className="aba-terminal" tabIndex={0} role="log" aria-label="O que a IVE fez"
      onScroll={(e) => {
        const el = e.currentTarget;
        noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      {linhas.length === 0 && <p>Nada ainda. O que ela fizer aparece aqui.</p>}
      {linhas.map((l, i) => (
        <div key={i} className={l.tipo}>
          <time>{relogio.format(l.t * 1000)}</time>
          <i aria-hidden>{MARCA[l.tipo]}</i>
          <span>{l.texto}</span>
        </div>
      ))}
    </div>
  );
}
