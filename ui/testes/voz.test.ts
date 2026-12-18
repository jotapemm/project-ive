/* Como o texto vira pedaços de fala. A voz feminina gera quase no tempo em
   que fala, então o tamanho do primeiro pedaço é a espera da pessoa. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { emPedacos, limpar } from "../src/voz.ts";

const LONGO = "Achei treze clientes na aba de dezembro, e dois deles estão sem boleto na pasta " +
  "do servidor, então deixei de fora. O resto está pronto para você revisar com calma amanhã.";

test("o primeiro pedaço é curto, e os outros não são longos", () => {
  const p = emPedacos(LONGO);
  assert.ok(p[0].length <= 50, p[0]);
  for (const x of p) assert.ok(x.length <= 110, x);
});

test("nenhuma palavra se perde no caminho", () => {
  for (const t of [LONGO, "oi", "Valor de R$ 1.240,50 no dia 20.", "a".repeat(300), "uma, duas, três"])
    assert.equal(emPedacos(t).join(" ").replace(/\s/g, ""), t.replace(/\s/g, ""));
});

test("número com vírgula não é cortado no meio", () => {
  for (const p of emPedacos("O valor que eu achei nesse boleto foi de 1.240,50 reais, e vence no dia vinte."))
    assert.doesNotMatch(p, /\d,$/);
});

test("nada para falar, nenhum pedaço", () => {
  assert.deepEqual(emPedacos(limpar("  \n ")), []);
});
