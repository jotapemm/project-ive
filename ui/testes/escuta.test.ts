/* Quando a pessoa parou de falar? Sem ninguém segurando tecla, é o silêncio
   que diz. `rms` é o volume de cada medida, 60 por segundo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarEscuta } from "../src/escuta.ts";

/** Toca trechos [segundos, volume] e devolve em que segundo a escuta decidiu. */
function tocar(trechos: [number, number][]) {
  const escuta = criarEscuta();
  let t = 0;
  for (const [segundos, volume] of trechos)
    for (let i = 0; i < segundos * 60; i++, t += 1000 / 60) {
      const balanco = volume * (0.8 + 0.4 * Math.abs(Math.sin(t / 90)));
      const r = escuta(balanco, t);
      if (r !== "ouvindo") return { r, t: t / 1000 };
    }
  return { r: "ouvindo", t: t / 1000 };
}

test("falou e parou: entende 2 segundos depois", () => {
  const { r, t } = tocar([[0.5, 0.002], [3, 0.1], [5, 0.002]]);
  assert.equal(r, "acabou");
  assert.ok(t > 5.3 && t < 5.8, String(t));
});

test("respirar no meio da frase não encerra", () => {
  assert.equal(tocar([[2, 0.1], [1.5, 0.002], [2, 0.1]]).r, "ouvindo");
});

test("sala barulhenta: o ar-condicionado não conta como voz", () => {
  const { r, t } = tocar([[0.5, 0.02], [3, 0.15], [5, 0.02]]);
  assert.equal(r, "acabou");
  assert.ok(t < 6.2, String(t));
});

test("começar a falar no mesmo instante também vale", () => {
  assert.equal(tocar([[2, 0.1], [0.2, 0.002], [2, 0.1], [4, 0.002]]).r, "acabou");
});

test("ninguém falou: desiste, e não manda silêncio para transcrever", () => {
  const { r, t } = tocar([[20, 0.003]]);
  assert.equal(r, "nada");
  assert.ok(t > 7 && t < 9);
});

test("não grava para sempre", () => {
  assert.ok(tocar([[200, 0.1]]).t <= 61);
});
