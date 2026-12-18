/* Onde a ilha fica, e quando ela aparece. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { aVista, lugar, lugarEm, REPOUSO } from "../lugar.mjs";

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
