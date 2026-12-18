/**
 * O modo avançado: mostra o terminal, o mapa e os detalhes técnicos. Só muda o
 * que aparece. Não é barreira de segurança.
 */

export const CHAVE = "ive-avancado";

export function carregar(): boolean {
  try {
    return localStorage.getItem(CHAVE) === "1";
  } catch {
    return false;
  }
}

export function guardar(sim: boolean): void {
  try {
    localStorage.setItem(CHAVE, sim ? "1" : "0");
  } catch {
    /* modo privado: vale só até fechar a aba */
  }
}
