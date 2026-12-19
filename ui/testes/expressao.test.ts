/* Qual cara ela faz em cada momento, e quem ganha quando são dois. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { expressaoDe, tempo } from "../src/expressao.ts";

test("cada momento tem a sua", () => {
  assert.equal(expressaoDe({}), "pronta");
  assert.equal(expressaoDe({ ouvindo: true }), "ouvindo");
  assert.equal(expressaoDe({ rodando: true }), "pensando");
  assert.equal(expressaoDe({ rodando: true, ferramenta: true }), "focada");
  assert.equal(expressaoDe({ pergunta: "plano" }), "tuavez");
  assert.equal(expressaoDe({ pergunta: "passo" }), "tuavez");
  assert.equal(expressaoDe({ pergunta: "mundo" }), "tuavez");
  assert.equal(expressaoDe({ pergunta: "fora_do_plano" }), "seria");
  assert.equal(expressaoDe({ problema: true }), "preocupada");
  assert.equal(expressaoDe({ fechou: true }), "feliz");
  assert.equal(expressaoDe({ fechou: true, pendencias: 2 }), "preocupada");
  assert.equal(expressaoDe({ pendencias: 2 }), "pronta");
  assert.equal(expressaoDe({ lembrou: true, rodando: true }), "piscadinha");
  assert.equal(expressaoDe({ falando: true }), "falando");
  assert.equal(expressaoDe({ dormindo: true }), "cochilando");
});

test("ouvindo, depois a vez da pessoa, depois problema, depois o resto", () => {
  const tudo = { ouvindo: true, pergunta: "plano", problema: true, rodando: true,
    ferramenta: true, fechou: true, falando: true, dormindo: true } as const;
  assert.equal(expressaoDe(tudo), "ouvindo");
  assert.equal(expressaoDe({ ...tudo, ouvindo: false }), "tuavez");
  assert.equal(expressaoDe({ ...tudo, ouvindo: false, pergunta: null }), "preocupada");
});

test("trabalhando ela não cochila, mesmo sem ninguém mexer no PC", () => {
  assert.equal(expressaoDe({ rodando: true, dormindo: true }), "pensando");
});

test("o tempo se lê como gente fala", () => {
  assert.equal(tempo(8), "8 s");
  assert.equal(tempo(72), "1 min 12 s");
  assert.equal(tempo(120), "2 min");
});
