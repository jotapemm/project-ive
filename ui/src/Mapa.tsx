/**
 * O mapa de execução: cada pedido como uma linha de estações. Clicar numa
 * mostra o que entrou e o que saiu.
 *
 * Vem do registro, e não da memória: serve igual para o trabalho de agora e
 * para o de três meses atrás.
 */

import { useState } from "react";
import type { TurnoDoRegistro } from "./api";
import { duracao, mapaDe } from "./registro.ts";

export function Mapa({ turnos }: { turnos: TurnoDoRegistro[] }) {
  const [escolhido, setEscolhido] = useState<{ turno: number; no: number } | null>(null);
  if (!turnos.length) return <p className="aba-vazia">Nada ainda. O caminho de cada pedido aparece aqui.</p>;

  const mapas = turnos.map((t) => ({ t, nos: mapaDe(t) }));
  const no = escolhido && mapas.find((m) => m.t.id === escolhido.turno)?.nos[escolhido.no];
  return (
    <div className={`aba-mapa ${no ? "com-detalhe" : ""}`}>
      <div className="linhas">
        {mapas.map(({ t, nos }) => (
          <section key={t.id}>
            <h2>{t.pedido}</h2>
            <ol>
              {nos.map((n, i) => {
                const aberto = escolhido?.turno === t.id && escolhido.no === i;
                return (
                  <li key={i} className={`${n.tipo} ${n.estado}`}>
                    <button aria-expanded={aberto} onClick={() => setEscolhido(aberto ? null : { turno: t.id, no: i })}>
                      <span>{n.titulo}</span>
                      {n.ms !== undefined && <small>{duracao(n.ms)}</small>}
                    </button>
                  </li>
                );
              })}
              {t.status === "em_andamento" && <li className="agora"><span>Agora</span></li>}
            </ol>
          </section>
        ))}
      </div>
      {no && (
        <aside aria-label={`Detalhe: ${no.titulo}`}>
          <h3>{no.titulo}</h3>
          <pre tabIndex={0}>{no.detalhe}</pre>
        </aside>
      )}
    </div>
  );
}
