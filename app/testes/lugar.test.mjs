/* Onde a ilha fica, e quando ela aparece. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { aVista, fracaoDe, lugar } from "../lugar.mjs";

const A = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const B = { id: 2, workArea: { x: 1920, y: -200, width: 1280, height: 984 } };
const pedir = (op) => lugar({ monitores: [A, B], principal: A, largura: 300, altura: 60, ...op });

test("nasce no topo e no centro do monitor principal", () => {
  assert.deepEqual(pedir({ guardado: { monitor: null, fracao: 0.5 } }), { x: 810, y: 0, width: 300, height: 60 });
});

test("fica no monitor em que foi deixada, contando a altura dele", () => {
  assert.deepEqual(pedir({ guardado: { monitor: 2, fracao: 0.5 } }), { x: 2410, y: -200, width: 300, height: 60 });
});

test("monitor desligado: volta para o principal, e não para fora da tela", () => {
  const r = pedir({ monitores: [A], guardado: { monitor: 2, fracao: 0.9 } });
  assert.ok(r.x >= 0 && r.x + r.width <= 1920);
});

test("crescer perto da borda não empurra nada para fora", () => {
  for (const fracao of [0, 0.02, 0.98, 1]) {
    const r = pedir({ guardado: { monitor: 1, fracao }, largura: 620 });
    assert.ok(r.x >= 0 && r.x + r.width <= 1920, `${fracao}: ${r.x}`);
  }
});

test("os números são inteiros: o Electron recusa meio pixel", () => {
  const r = pedir({ guardado: { monitor: 1, fracao: 1 / 3 }, largura: 301.4, altura: 59.2 });
  for (const v of Object.values(r)) assert.ok(Number.isInteger(v));
  assert.ok(r.width >= 302 && r.height >= 60); // para cima: cortar meio pixel come a borda
});

test("guardar e ler o lugar dá no mesmo", () => {
  const f = fracaoDe(B, 2410 + 150);
  assert.equal(pedir({ guardado: { monitor: 2, fracao: f } }).x, 2410);
  assert.equal(fracaoDe(A, -500), 0);
  assert.equal(fracaoDe(A, 99999), 1);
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
