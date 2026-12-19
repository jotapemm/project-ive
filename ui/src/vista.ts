/** O que a ilha mostra agora. A ordem dos `if` é a regra. */

import type { EstadoMic } from "./microfone";
import { limpar } from "./voz.ts";

export type Vista =
  | "nada" | "quieta" | "escrevendo" | "ouvindo" | "entendendo"
  | "trabalhando" | "vez" | "fechou" | "problema";

export function vistaDe({ nome, emFoco, mic, escrevendo, pergunta, rodando, novidade }: {
  nome: string;
  /** A janela grande está na frente. */
  emFoco: boolean;
  mic: EstadoMic;
  escrevendo: boolean;
  pergunta: boolean;
  rodando: boolean;
  /** Um resultado ou um erro que a pessoa ainda não viu. */
  novidade: "ive" | "erro" | null;
}): Vista {
  if (!nome) return "nada";
  if (mic === "gravando") return "ouvindo";
  if (mic === "ouvindo") return "entendendo";
  if (emFoco) return "quieta"; // a janela já está dizendo tudo
  if (pergunta) return "vez";
  if (rodando) return "trabalhando";
  if (escrevendo) return "escrevendo";
  if (novidade) return novidade === "erro" ? "problema" : "fechou";
  return "quieta";
}

/**
 * A resposta em uma linha: a primeira frase. Muito curta ("Pronto!"), leva a
 * seguinte junto, porque é nela que está a notícia.
 */
export function resumo(texto: string): string {
  const frases = limpar(texto.split(/\n\s*\n/)[0]).split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  return (frases[0].length < 14 && frases[1] ? `${frases[0]} ${frases[1]}` : frases[0]).trim();
}
