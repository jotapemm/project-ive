/**
 * O modelo que a pessoa escolheu na caixa, para a ilha usar o mesmo.
 *
 * Vale só enquanto o programa está aberto (o main.tsx apaga ao abrir): um
 * modelo pago não pode ficar ligado de um dia para o outro sem querer. No
 * navegador não se guarda nada, porque não há outra tela para combinar.
 */

import type { Modelo } from "./api";
import { casca } from "./casca";

export const CHAVE = "ive-modelo";

export function carregar(): Modelo | null {
  if (!casca) return null;
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? "null");
  } catch {
    return null;
  }
}

export function guardar(m: Modelo | null): void {
  if (casca) localStorage.setItem(CHAVE, JSON.stringify(m));
}
