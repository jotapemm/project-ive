/**
 * A IVE presente durante a conversa: o rosto e, ao lado, em que pé ela está.
 *
 * Fica logo acima da caixa, e não dentro da conversa: rolando para reler
 * algo lá em cima, a pessoa ainda vê quando ela fica roxa.
 */

import { useEffect, useState } from "react";
import type { Expressao } from "./cara";
import { tempo } from "./expressao";
import { ESTADO } from "./frases";
import { Rosto } from "./Rosto";

/** A partir daqui (s), "Pensando" sozinho começa a parecer travado. */
const DEMORA = 30;

/** Segundos desde que `ativo` ligou. Zera quando desliga. */
export function useCronometro(ativo: boolean): number {
  const [s, setS] = useState(0);
  useEffect(() => {
    setS(0);
    if (!ativo) return;
    const inicio = Date.now();
    const id = setInterval(() => setS((Date.now() - inicio) / 1000), 1000);
    return () => clearInterval(id);
  }, [ativo]);
  return s;
}

/** O que está escrito ao lado do rosto. */
export function estadoPorExtenso(
  e: Expressao,
  { segundos, local, fazendo = null, pendencias = 0 }: {
    segundos: number; local: boolean; fazendo?: string | null; pendencias?: number;
  },
): string {
  if (fazendo && (e === "pensando" || e === "focada")) return fazendo;
  if (e === "pensando" && local && segundos > DEMORA) return "O modelo local ainda está pensando";
  if (e === "preocupada" && pendencias)
    return pendencias === 1 ? "1 linha precisa de você" : `${pendencias} linhas precisam de você`;
  return ESTADO[e];
}

export function Presenca({
  expressao, trabalhando, local, fazendo, conta, pendencias,
}: {
  expressao: Expressao;
  /** Rodando, e não parada numa pergunta: é quando o tempo corre. */
  trabalhando: boolean;
  local: boolean;
  /** "Lendo a planilha", ou o passo do plano. */
  fazendo: string | null;
  /** "9 de 13 boletos conferidos". */
  conta: string | null;
  pendencias: number;
}) {
  const segundos = useCronometro(trabalhando);
  return (
    <div className="presenca">
      <Rosto expressao={expressao} tamanho={44} />
      <p role="status">{estadoPorExtenso(expressao, { segundos, local, fazendo, pendencias })}</p>
      {conta && <span className="conta">{conta}</span>}
      {/* Fora do status: o leitor de tela anunciaria cada segundo. */}
      {trabalhando && segundos >= 3 && <time aria-hidden>{tempo(segundos)}</time>}
    </div>
  );
}
