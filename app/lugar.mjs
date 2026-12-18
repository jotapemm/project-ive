/*
 * Onde a ilha fica e quando aparece. Só conta, sem Electron.
 *
 * O lugar é guardado como FRAÇÃO da largura do monitor, e pelo centro: assim
 * ela cresce para os dois lados, e mudar a resolução não a joga para fora.
 */

const prende = (v, a, b) => Math.max(a, Math.min(b, v));

export function lugar({ monitores, principal, guardado, largura, altura }) {
  const { workArea: area } = monitores.find((m) => m.id === guardado.monitor) ?? principal;
  const width = Math.ceil(largura), height = Math.ceil(altura);
  const x = Math.round(area.x + area.width * guardado.fracao - width / 2);
  return {
    x: prende(x, area.x, Math.max(area.x, area.x + area.width - width)),
    y: area.y,
    width,
    height,
  };
}

export const fracaoDe = ({ workArea: area }, centro) => prende((centro - area.x) / area.width, 0, 1);

/** `vez` = roxa, esperando pela pessoa. `emUso` = ouvindo, ou com o cursor nela. */
export function aVista({ ligada, pronta, largura, cheia, vez, emUso }) {
  return ligada && pronta && largura > 0 && (!cheia || vez || emUso);
}
