/**
 * Uma conversa que já aconteceu, só para ler. Vem do registro.
 *
 * "Pedir de novo" escreve o pedido na caixa da conversa de agora. Quem manda é
 * a pessoa, depois de trocar o mês.
 */

import type { ReactNode } from "react";
import type { TurnoDoRegistro } from "./api";

const dia = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export function Antiga({ turnos, aoPedirDeNovo, aoVoltar, children }: {
  turnos: TurnoDoRegistro[];
  aoPedirDeNovo: (pedido: string) => void;
  aoVoltar: () => void;
  /** As mensagens, desenhadas como as de agora. */
  children: ReactNode;
}) {
  return (
    <main className="antiga">
      <div className="conversa"><div className="mensagens">{children}</div></div>
      <footer>
        <p>Conversa de {dia.format(new Date(turnos[0].iniciada_em))}, só para ler.</p>
        <div className="acoes">
          <button className="sim" onClick={() => aoPedirDeNovo(turnos[0].pedido)}>Pedir de novo</button>
          <button onClick={aoVoltar}>Voltar para agora</button>
        </div>
      </footer>
    </main>
  );
}
