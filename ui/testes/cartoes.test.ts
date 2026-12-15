import { test } from "node:test";
import assert from "node:assert/strict";
import { decidir, semEfeito } from "../src/cartoes.ts";

const cartao = (id: number, decisao?: string) => ({ tipo: "plano", pergunta: { id }, decisao });
const decisoes = (l: { decisao?: string }[]) => l.map((c) => c.decisao);

test("a resposta vai só para o último cartão: o número recomeça a cada conversa", () => {
  const lista = [cartao(1, "Aprovado."), cartao(1)];
  assert.deepEqual(decisoes(decidir(lista, 1, "Recusado.", true)), ["Aprovado.", "Recusado."]);
});

test("sem sobrescrever, a decisão que já está no cartão fica", () => {
  assert.deepEqual(decisoes(decidir([cartao(1, "Aprovado passo a passo")], 1, "Aprovado.", false)),
    ["Aprovado passo a passo"]);
});

test("conversa perdida fecha os cartões que esperavam, e só eles", () => {
  const lista = [cartao(1, "Aprovado."), { tipo: "plano" }, { tipo: "voce" }, cartao(2)];
  const r = decisoes(semEfeito(lista));
  assert.deepEqual(r.slice(0, 3), ["Aprovado.", undefined, undefined]);
  assert.match(r[3]!, /^Sem efeito/);
});
