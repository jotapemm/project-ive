/**
 * Embaixo: a tabela, o terminal e o mapa, em abas.
 *
 * No perfil simples só existe a tabela, e só quando há uma. As outras duas são
 * do modo avançado. Numa janela estreita o plano, que fica à direita, vira
 * aba também.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { olharPara } from "./cara";
import { Traco } from "./Traco";

export type Aba = "plano" | "tabela" | "terminal" | "mapa";
const NOMES: Record<Exclude<Aba, "plano">, string> = {
  tabela: "Tabela", terminal: "Terminal", mapa: "Mapa de execução",
};
const ABRIR = "M6 15l6-6 6 6", FECHAR = "M6 9l6 6 6-6";

export function Base({ abas, aberta, aoAbrir, nomeDoPlano }: {
  /** Só as que existem agora, na ordem em que aparecem. */
  abas: Partial<Record<Aba, ReactNode>>;
  aberta: Aba | null;
  aoAbrir: (a: Aba | null) => void;
  /** Sem plano aprovado, o painel só tem a contagem. */
  nomeDoPlano: string;
}) {
  const nomes = Object.keys(abas) as Aba[];
  const atual = aberta && abas[aberta] ? aberta : null;
  const caixa = useRef<HTMLElement>(null);
  // Algo novo abriu embaixo: ela olha para lá.
  useEffect(() => {
    const r = caixa.current?.getBoundingClientRect();
    if (atual && r) olharPara(r.left + r.width / 2, r.top + r.height / 2);
  }, [atual]);
  if (!nomes.length) return null;

  return (
    <section ref={caixa} className={`base ${atual ? "aberta" : ""} ${nomes.join(" ")}`} aria-label="Detalhes do trabalho">
      <div
        className="abas" role="tablist"
        onKeyDown={(e) => {
          const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!passo) return;
          const botoes = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')].filter((b) => b.offsetWidth);
          const i = botoes.indexOf(document.activeElement as HTMLElement);
          botoes[(i + passo + botoes.length) % botoes.length]?.focus();
        }}
      >
        {nomes.map((a) => (
          <button
            key={a} role="tab" id={`aba-${a}`} className={`aba-de-${a}`}
            aria-selected={a === atual} aria-controls="aba-aberta"
            tabIndex={a === (atual ?? nomes[0]) ? 0 : -1}
            onClick={() => aoAbrir(a === atual ? null : a)}
          >
            {a === "plano" ? nomeDoPlano : NOMES[a]}
          </button>
        ))}
        <button
          className="dobrar" onClick={() => aoAbrir(atual ? null : nomes.at(-1) === "plano" ? "plano" : nomes.find((n) => n !== "plano")!)}
          aria-label={atual ? "Recolher" : "Abrir"} title={atual ? "Recolher" : "Abrir"}
        >
          <Traco d={atual ? FECHAR : ABRIR} />
        </button>
      </div>
      {atual && <div id="aba-aberta" role="tabpanel" aria-labelledby={`aba-${atual}`}>{abas[atual]}</div>}
    </section>
  );
}
