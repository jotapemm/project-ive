/** O jeito de aprovar escolhido na caixa, guardado de uma vez para a outra. */

import type { Modo } from "./api";
import { MODOS } from "./Plano";

export const CHAVE = "ive-modo";

export function carregar(): Modo {
  try {
    const m = localStorage.getItem(CHAVE);
    return m !== null && Object.hasOwn(MODOS, m) ? (m as Modo) : "automatico";
  } catch {
    return "automatico";
  }
}

export function guardar(m: Modo): void {
  try {
    localStorage.setItem(CHAVE, m);
  } catch {
    /* modo privado: vale só até fechar a aba */
  }
}
