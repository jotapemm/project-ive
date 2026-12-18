/**
 * Qual cara a IVE faz agora.
 *
 * A ordem dos `if` é a regra: ouvindo, depois a vez da pessoa, depois
 * problema, depois o resto. Mudou a ordem, mudou o que ela diz.
 */

import type { Pergunta } from "./api";
import type { Expressao } from "./cara";

export type Momento = {
  ouvindo: boolean;
  /** A categoria da pergunta que espera resposta, se houver uma. */
  pergunta: Pergunta["categoria"] | null;
  /** A última coisa da conversa foi um erro. */
  problema: boolean;
  /** Acabou de reconhecer um trabalho que já fez. */
  lembrou: boolean;
  /** Acabou de terminar um trabalho. */
  fechou: boolean;
  /** Quantas linhas da tabela pedem a atenção da pessoa. */
  pendencias: number;
  falando: boolean;
  rodando: boolean;
  /** Com uma ferramenta em uso agora. */
  ferramenta: boolean;
  /** Ninguém mexe no computador há um bom tempo. */
  dormindo: boolean;
};

export function expressaoDe(m: Partial<Momento>): Expressao {
  if (m.ouvindo) return "ouvindo";
  if (m.pergunta) return m.pergunta === "fora_do_plano" ? "seria" : "tuavez";
  if (m.problema) return "preocupada";
  if (m.lembrou) return "piscadinha";
  // Terminou, mas não está tudo certo: sorrir esconderia o que falta.
  if (m.fechou) return m.pendencias ? "preocupada" : "feliz";
  if (m.falando) return "falando";
  if (m.rodando) return m.ferramenta ? "focada" : "pensando";
  return m.dormindo ? "cochilando" : "pronta";
}

/** Segundos como gente fala: "8 s", "1 min 12 s", "2 min". */
export function tempo(segundos: number): string {
  const min = Math.floor(segundos / 60), s = Math.floor(segundos % 60);
  if (!min) return `${s} s`;
  return s ? `${min} min ${s} s` : `${min} min`;
}
