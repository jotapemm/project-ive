import { test } from "node:test";
import assert from "node:assert/strict";
import { saudacao, saudacoes } from "../src/frases.ts";

const as = (h: number) => new Date(2026, 11, 15, h);

test("bom dia, boa tarde e boa noite na hora certa", () => {
  assert.equal(saudacoes("Ana", as(8))[0], "Bom dia, Ana.");
  assert.equal(saudacoes("Ana", as(12))[0], "Boa tarde, Ana.");
  assert.equal(saudacoes("Ana", as(18))[0], "Boa noite, Ana.");
  assert.equal(saudacoes("Ana", as(2))[0], "Boa noite, Ana.");
});

test("chama pelo primeiro nome", () => {
  for (const f of saudacoes("Ana Paula Souza", as(8))) assert.match(f, /\bAna[.?,]/);
});

test("sem nome não sobra vírgula pendurada", () => {
  for (const f of saudacoes("", as(8))) assert.doesNotMatch(f, /,\s*[.?]|^,|\s[.?]/);
});

test("nada de planilha nem pepino, e o que manda para hoje está lá", () => {
  const todas = saudacoes("Ana", as(8)).join(" ");
  assert.doesNotMatch(todas, /planilha|pepino|mesa/i);
  assert.match(todas, /o que manda para hoje\?/);
});

test("duas conversas seguidas não abrem com a mesma frase", () => {
  let antes = saudacao("Ana", as(8));
  for (let i = 0; i < 50; i++) {
    const agora = saudacao("Ana", as(8));
    assert.notEqual(agora, antes);
    antes = agora;
  }
});
