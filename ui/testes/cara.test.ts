/*
 * O rosto é conta pura: expressão + olhar + tempo → formas. O que se prova é
 * que nenhuma combinação desfaz a cara, e que roxo só quer dizer uma coisa.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPRESSOES, formas, noLimite, olhar, olharPara, pose, vida, type Expressao } from "../src/cara.ts";

const TODAS = Object.keys(EXPRESSOES) as Expressao[];
const num = (v: unknown) => Number(v);

/** Os quatro cantos do olho, com a espessura do traço, longe do centro. */
function alcance(f: ReturnType<typeof formas>): number {
  let longe = 0;
  for (const { olho } of f.lados) {
    const [, cx, cy] = String(olho.transform).match(/translate\((\S+) (\S+)\)/)!.map(Number);
    const r = num(olho.strokeWidth) / 2;
    const p = String(olho.d).match(/-?\d+(\.\d+)?/g)!.map(Number);
    // M xo,fora Q 0,_ -xo,dentro L -xo,mh Q 0,_ xo,mh
    for (const [x, y] of [[p[0], p[1]], [p[4], p[5]], [p[6], p[7]], [p[10], p[11]]])
      longe = Math.max(longe, Math.hypot(cx + x, cy + y) + r);
  }
  return longe;
}

test("os olhos nunca saem do círculo, em nenhuma expressão e nenhum olhar", () => {
  for (const e of TODAS)
    for (let yaw = -60; yaw <= 60; yaw += 10)
      for (let pitch = -45; pitch <= 45; pitch += 9) {
        const p = pose(e);
        const a = alcance(formas({ ...p, ...noLimite({ yaw: p.yaw + yaw, pitch: p.pitch + pitch }) }));
        assert.ok(a <= 100, `${e} olhando ${yaw},${pitch}: ${a.toFixed(1)}`);
      }
});

test("nenhuma conta vira NaN, nem piscando, nem nascendo", () => {
  for (const e of TODAS)
    for (const abre of [0, 0.3, 1])
      for (const nasce of [null, 0, 0.2, 0.5, 0.65, 0.75, 0.99])
        assert.doesNotMatch(JSON.stringify(formas(pose(e), abre, nasce)), /NaN|null|Infinity/);
});

test("roxa é só quando espera pela pessoa", () => {
  const cara = (e: Expressao) => formas(pose(e)).corpo.fill;
  const roxas = TODAS.filter((e) => cara(e) === "rgb(130,87,245)");
  assert.deepEqual(roxas.sort(), ["seria", "tuavez"]);
  for (const e of TODAS.filter((e) => !roxas.includes(e))) assert.equal(cara(e), "rgb(242,242,247)", e);
});

test("a bochecha acompanha o olhar", () => {
  const x = (yaw: number) => num(formas({ ...pose("pronta"), yaw }).lados[1].bochecha.x);
  assert.ok(x(20) > x(0) && x(0) > x(-20));
});

test("ela nasce do pingo: quadrado, pequeno e roxo, e termina como rosto", () => {
  const inicio = formas(pose("pronta"), 1, 0).corpo;
  assert.equal(inicio.width, 30);
  assert.equal(inicio.rx, 0);
  assert.equal(inicio.fill, "rgb(130,87,245)");
  const fim = formas(pose("pronta"), 1, null).corpo;
  assert.equal(fim.width, 200);
  assert.equal(fim.rx, 100);
});

test("ouvindo, o olho abre com a voz da pessoa", () => {
  assert.ok(vida("ouvindo", 1, 1, 0, 1).h > vida("ouvindo", 1, 1, 0, 0).h);
});

test("cochilando não se mexe: o processador é do modelo local", () => {
  assert.deepEqual(vida("cochilando", 1, 1, 0, 0), vida("cochilando", 7, 9, 0, 0));
});

test("ela olha para o que mexeu, e perde o interesse se nada mais mexe", (t) => {
  let agora = 1000;
  t.mock.method(performance, "now", () => agora);
  olharPara(900, 500);
  assert.ok(olhar(100, 500).yaw > 20);
  agora += 5000;
  assert.deepEqual(olhar(100, 500), { yaw: 0, pitch: 0 });
});

test("as caras que duram minutos ficam quietas entre um salto e outro", () => {
  for (const e of ["pronta", "pensando", "focada", "tuavez", "seria"] as const) {
    let iguais = 0;
    for (let u = 0; u < 12; u += 0.05)
      if (JSON.stringify(vida(e, u, u, 0, 0)) === JSON.stringify(vida(e, u + 0.05, u + 0.05, 0, 0))) iguais++;
    assert.ok(iguais / 240 > 0.75, `${e}: quieta em ${Math.round(iguais / 2.4)}% do tempo`);
  }
});
