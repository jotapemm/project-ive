/* Onde a ilha fica, e quando ela aparece. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { aVista, juntar, lugar, lugarEm, palco, REPOUSO } from "../lugar.mjs";

const A = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const B = { id: 2, workArea: { x: 1920, y: -200, width: 1280, height: 984 } };
const pedir = (guardado, op = {}) =>
  lugar({ monitores: [A, B], principal: A, guardado, largura: 300, altura: REPOUSO, ...op });
const dentro = (r, { workArea: a }) =>
  r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;

test("nasce no topo e no centro do monitor principal, sem encostar na borda", () => {
  assert.deepEqual(pedir({ monitor: null, fracao: 0.5, descida: 0 }), { x: 810, y: 6, width: 300, height: REPOUSO });
});

test("ajuste guardado antes de ela andar para baixo: continua no topo", () => {
  assert.equal(pedir({ monitor: 1, fracao: 0.5 }).y, 6);
});

test("fica em qualquer ponto da tela: guardar e ler dá no mesmo", () => {
  for (const monitor of [A, B])
    for (const [cx, topo] of [[300, 40], [640, 500], [1000, 860]]) {
      const centro = monitor.workArea.x + cx, alto = monitor.workArea.y + topo;
      const r = pedir(lugarEm(monitor, centro, alto));
      assert.ok(Math.abs(r.x + 150 - centro) <= 1 && Math.abs(r.y - alto) <= 1, JSON.stringify(r));
    }
});

test("em cima ela cresce para baixo, e embaixo cresce para cima", () => {
  const alto = lugarEm(A, 900, 100), baixo = lugarEm(A, 900, 900);
  assert.equal(pedir(alto, { altura: 160 }).y, pedir(alto).y);
  const antes = pedir(baixo), depois = pedir(baixo, { altura: 160 });
  assert.equal(depois.y + depois.height, antes.y + antes.height);
});

test("nunca sai da tela, em canto nenhum e tamanho nenhum", () => {
  for (const monitor of [A, B])
    for (const x of [-9999, 0, 0.5, 9999]) for (const y of [-9999, 0, 500, 9999])
      for (const [largura, altura] of [[46, 46], [620, 60], [480, 170]]) {
        const r = pedir(lugarEm(monitor, x, y), { largura, altura });
        assert.ok(dentro(r, monitor), JSON.stringify([monitor.id, x, y, r]));
      }
});

test("monitor desligado: volta para o principal, e não para fora da tela", () => {
  assert.ok(dentro(pedir({ monitor: 2, fracao: 0.9, descida: 0.9 }, { monitores: [A] }), A));
});

const noPalco = (guardado, op = {}) =>
  palco({ monitores: [A, B], principal: A, guardado, largura: 300, altura: REPOUSO, ...op });

test("o palco não se mexe quando ela cresce ou encolhe: só o desenho muda dentro dele", () => {
  for (const [cx, topo] of [[10, 10], [900, 6], [1900, 500], [960, 1030], [5, 900]]) {
    const onde = lugarEm(A, cx, topo);
    const janelas = [[48, 48], [161, 48], [620, 60], [480, 170]]
      .map(([largura, altura]) => JSON.stringify(noPalco(onde, { largura, altura }).janela));
    assert.equal(new Set(janelas).size, 1, janelas.join(" "));
  }
});

test("o desenho cai no lugar certo da tela, e cabe inteiro no palco", () => {
  for (const monitor of [A, B])
    for (const x of [-9999, 0, 2000, 9999]) for (const y of [-9999, 300, 9999])
      for (const [largura, altura] of [[48, 48], [620, 60], [480, 170], [640, 400]]) {
        const onde = lugarEm(monitor, x, y), { janela, desenho } = noPalco(onde, { largura, altura });
        const certo = pedir(onde, { largura, altura });
        assert.deepEqual([janela.x + desenho.x, janela.y + desenho.y], [certo.x, certo.y]);
        assert.ok(desenho.x >= 0 && desenho.y >= 0);
        assert.ok(desenho.x + desenho.width <= janela.width && desenho.y + desenho.height <= janela.height);
      }
});

test("arrastada de ponta a ponta, ela quieta não pula dentro da janela", () => {
  const vistos = new Set();
  for (let x = -50; x <= 1970; x += 101) for (let y = -50; y <= 1090; y += 57) {
    const { desenho } = noPalco(lugarEm(A, x, y), { largura: REPOUSO, altura: REPOUSO });
    vistos.add(`${desenho.x},${desenho.y}`);
  }
  assert.equal(vistos.size, 1, [...vistos].join(" "));
});

test("durante a animação vale a soma dos dois tamanhos", () => {
  assert.deepEqual(juntar({ x: 10, y: 0, width: 50, height: 48 }, { x: 0, y: 0, width: 90, height: 160 }),
    { x: 0, y: 0, width: 90, height: 160 });
  assert.deepEqual(juntar({ x: 5, y: 100, width: 50, height: 48 }, { x: 20, y: 20, width: 90, height: 128 }),
    { x: 5, y: 20, width: 105, height: 128 });
});

test("os números são inteiros: o Electron recusa meio pixel", () => {
  const r = pedir({ monitor: 1, fracao: 1 / 3, descida: 1 / 7 }, { largura: 301.4, altura: 59.2 });
  for (const v of Object.values(r)) assert.ok(Number.isInteger(v));
  assert.ok(r.width >= 302 && r.height >= 60); // para cima: cortar meio pixel come a borda
});

test("tela cheia esconde, menos quando é a vez da pessoa ou ela está usando", () => {
  const base = { ligada: true, pronta: true, largura: 100, cheia: false, vez: false, emUso: false };
  assert.equal(aVista(base), true);
  assert.equal(aVista({ ...base, cheia: true }), false);
  assert.equal(aVista({ ...base, cheia: true, vez: true }), true);
  assert.equal(aVista({ ...base, cheia: true, emUso: true }), true);
  assert.equal(aVista({ ...base, ligada: false, vez: true }), false);
  assert.equal(aVista({ ...base, pronta: false }), false);
  assert.equal(aVista({ ...base, largura: 0 }), false);
});
