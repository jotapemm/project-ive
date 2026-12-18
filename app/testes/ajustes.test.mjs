/* O que a pessoa escolheu, guardado num arquivo que pode estar de qualquer jeito. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajustes, PADRAO } from "../ajustes.mjs";

const arquivo = (texto) => {
  const a = join(mkdtempSync(join(tmpdir(), "ive-")), "ajustes.json");
  if (texto !== undefined) writeFileSync(a, texto);
  return a;
};

test("sem arquivo, ou com ele estragado, vale o padrão", () => {
  for (const t of [undefined, "", "{", "null", "[]", "7"])
    assert.deepEqual(new Ajustes(arquivo(t)).valores, PADRAO);
});

test("valor de tipo errado volta ao padrão, e o resto fica", () => {
  const a = new Ajustes(arquivo(JSON.stringify({ ilha: "sim", atalho: "F9", lugar: { monitor: 3, fracao: 9 }, lixo: 1 })));
  assert.deepEqual(a.valores, { ilha: true, atalho: "F9", lugar: PADRAO.lugar });
});

test("mudar guarda, e a próxima abertura lê", () => {
  const a = arquivo();
  new Ajustes(a).mudar({ ilha: false, lugar: { monitor: 2, fracao: 0.25 } });
  assert.deepEqual(new Ajustes(a).valores, { ...PADRAO, ilha: false, lugar: { monitor: 2, fracao: 0.25 } });
  assert.doesNotMatch(readFileSync(a, "utf8"), /lixo/);
});

test("sem conseguir gravar, segue valendo até fechar", () => {
  const a = new Ajustes(join(tmpdir(), "nao", "existe", "a.json"));
  a.mudar({ ilha: false });
  assert.equal(a.valores.ilha, false);
});
