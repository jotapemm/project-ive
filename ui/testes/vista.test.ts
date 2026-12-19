/* O que a ilha mostra em cada momento. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resumo, vistaDe } from "../src/vista.ts";

const base = { nome: "Ana", emFoco: false, mic: "parado", escrevendo: false,
  pergunta: false, rodando: false, novidade: null } as const;

test("cada momento tem a sua vista", () => {
  assert.equal(vistaDe(base), "quieta");
  assert.equal(vistaDe({ ...base, mic: "gravando" }), "ouvindo");
  assert.equal(vistaDe({ ...base, mic: "ouvindo" }), "entendendo");
  assert.equal(vistaDe({ ...base, escrevendo: true }), "escrevendo");
  assert.equal(vistaDe({ ...base, rodando: true }), "trabalhando");
  assert.equal(vistaDe({ ...base, rodando: true, pergunta: true }), "vez");
  assert.equal(vistaDe({ ...base, novidade: "ive" }), "fechou");
  assert.equal(vistaDe({ ...base, novidade: "erro" }), "problema");
});

test("antes de a pessoa dizer o nome, não tem ilha", () => {
  assert.equal(vistaDe({ ...base, nome: "", rodando: true }), "nada");
});

test("com a janela na frente ela se encolhe, menos se a pessoa está falando com ela", () => {
  assert.equal(vistaDe({ ...base, emFoco: true, rodando: true, pergunta: true }), "quieta");
  assert.equal(vistaDe({ ...base, emFoco: true, mic: "gravando" }), "ouvindo");
});

test("a pergunta passa na frente do que estava sendo escrito", () => {
  assert.equal(vistaDe({ ...base, escrevendo: true, pergunta: true, rodando: true }), "vez");
});

test("o resultado em uma linha: a primeira frase, sem enfeite", () => {
  assert.equal(resumo("**Pronto!** São 8 clientes.\n\n- um\n- dois"), "Pronto! São 8 clientes.");
  assert.equal(resumo("São 8 clientes, e 2 sem e-mail. Quer ver quais?"), "São 8 clientes, e 2 sem e-mail.");
  assert.equal(resumo("O total é 1.240,50 e vence dia 20. Ok?"), "O total é 1.240,50 e vence dia 20.");
  assert.equal(resumo("sem ponto nenhum"), "sem ponto nenhum");
  assert.equal(resumo("   "), "");
});
