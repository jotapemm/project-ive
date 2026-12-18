/*
 * Onde a ilha fica e quando aparece. Só conta, sem Electron.
 *
 * O lugar é guardado em FRAÇÕES do monitor, e não em pixels: mudar a resolução
 * ou desligar uma tela não a joga para fora.
 *   fracao    o centro dela, da esquerda (0) à direita (1)
 *   descida   do alto (0) ao pé (1), medida com ela em repouso
 */

const FOLGA = 6; // px até a borda da tela
export const REPOUSO = 48; // a altura dela quieta; a mesma do .ilha no ilha.css

const prende = (v, a, b) => Math.max(a, Math.min(b, v));
const curso = (area) => area.height - 2 * FOLGA - REPOUSO; // o quanto ela pode descer

export function lugar({ monitores, principal, guardado, largura, altura }) {
  const { workArea: area } = monitores.find((m) => m.id === guardado.monitor) ?? principal;
  const width = Math.ceil(largura), height = Math.ceil(altura);
  const { fracao, descida = 0 } = guardado;
  const topo = area.y + FOLGA + descida * curso(area);
  return {
    // Cresce para os dois lados, e para onde houver tela: em cima, para
    // baixo; embaixo, para cima.
    x: encaixa(area.x + area.width * fracao - width / 2, area.x, area.width, width),
    y: encaixa(descida > 0.5 ? topo + REPOUSO - height : topo, area.y, area.height, height),
    width,
    height,
  };
}

function encaixa(v, inicio, total, tamanho) {
  const primeiro = inicio + FOLGA;
  return Math.round(prende(v, primeiro, Math.max(primeiro, inicio + total - FOLGA - tamanho)));
}

/** O que guardar para ela ficar com o centro em `centro` e o topo em `topo`. */
export function lugarEm(monitor, centro, topo) {
  const { workArea: area, id } = monitor;
  return {
    monitor: id,
    fracao: prende((centro - area.x) / area.width, 0, 1),
    descida: prende((topo - area.y - FOLGA) / curso(area), 0, 1),
  };
}

/** `vez` = roxa, esperando pela pessoa. `emUso` = ouvindo, ou com o cursor nela. */
export function aVista({ ligada, pronta, largura, cheia, vez, emUso }) {
  return ligada && pronta && largura > 0 && (!cheia || vez || emUso);
}
