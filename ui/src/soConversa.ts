/**
 * O botão "Só conversa", guardado de uma vez para a outra.
 *
 * Vale na janela e na ilha: quem pediu para ela não mexer em nada não pode
 * ser desobedecido só porque falou pela outra tela.
 */

export const CHAVE = "ive-so-conversa";

export function carregar(): boolean {
  try {
    return localStorage.getItem(CHAVE) === "1";
  } catch {
    return false;
  }
}

export function guardar(ligado: boolean): void {
  try {
    localStorage.setItem(CHAVE, ligado ? "1" : "0");
  } catch {
    /* modo privado: vale só até fechar a aba */
  }
}
