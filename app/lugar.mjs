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

/** O tamanho da janela transparente em que ela se desenha. Cresce se precisar. */
const PALCO = { largura: 1280, altura: 560 };

/**
 * A janela fica PARADA, maior que o desenho, e a ilha cresce e encolhe dentro
 * dela: mexer no tamanho de uma janela a cada quadro treme no Windows. O que
 * sobra em volta é recortado (ver setShape, no ilha.mjs), e não segura clique.
 *
 * Ela quieta cai sempre no meio da janela, com espaço para crescer a qualquer
 * lado. A janela pode passar da beirada da tela; o desenho, nunca. Se fosse a
 * janela a parar na borda, arrastar faria o desenho pular dentro dela.
 *
 * `desenho` é onde ela cai dentro da janela.
 */
export function palco(op) {
  const alvo = lugar(op), quieta = lugar({ ...op, largura: REPOUSO, altura: REPOUSO });
  const width = Math.max(PALCO.largura, 2 * alvo.width), height = Math.max(PALCO.altura, 2 * alvo.height);
  const x = Math.round(quieta.x + (REPOUSO - width) / 2), y = Math.round(quieta.y + (REPOUSO - height) / 2);
  return { janela: { x, y, width, height }, desenho: { ...alvo, x: alvo.x - x, y: alvo.y - y } };
}

/** O menor retângulo que tem os dois dentro. */
export function juntar(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {
    x, y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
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
