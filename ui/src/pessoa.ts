/**
 * Como a pessoa quer ser chamada.
 *
 * Fica só neste navegador. Quando a conta iPEX existir, o nome vem dela e
 * este arquivo some. Ele não é login e não protege nada.
 */

export const CHAVE = "ive-nome";

export function carregar(): string {
  try {
    return localStorage.getItem(CHAVE) ?? "";
  } catch {
    return "";
  }
}

/** Guarda e devolve o nome arrumado (sem espaço sobrando). */
export function guardar(bruto: string): string {
  const nome = bruto.trim().replace(/\s+/g, " ").slice(0, 40);
  try {
    localStorage.setItem(CHAVE, nome);
  } catch {
    /* modo privado: vale só até fechar a aba */
  }
  return nome;
}
