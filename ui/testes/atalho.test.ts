/* Das teclas apertadas para o jeito do Electron, e de volta para gente. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerTeclas, porExtenso } from "../src/atalho.ts";

const apertar = (code: string, mods: string[] = [], key = "") => ({
  code, key,
  ctrlKey: mods.includes("ctrl"), altKey: mods.includes("alt"),
  shiftKey: mods.includes("shift"), metaKey: mods.includes("win"),
});

test("combinações que servem", () => {
  assert.deepEqual(lerTeclas(apertar("KeyI", ["ctrl", "alt"])), { teclas: "Control+Alt+I" });
  assert.deepEqual(lerTeclas(apertar("Digit7", ["ctrl", "shift"])), { teclas: "Control+Shift+7" });
  assert.deepEqual(lerTeclas(apertar("Space", ["ctrl", "alt"])), { teclas: "Control+Alt+Space" });
  assert.deepEqual(lerTeclas(apertar("F9")), { teclas: "F9" });
});

test("só o Ctrl apertado ainda não é um atalho: espera a próxima tecla", () => {
  assert.equal(lerTeclas(apertar("ControlLeft", ["ctrl"])), null);
  assert.equal(lerTeclas(apertar("AltRight", ["alt"])), null);
});

test("não deixa tomar o Ctrl + C de todo mundo", () => {
  for (const t of [apertar("KeyC", ["ctrl"]), apertar("KeyA"), apertar("KeyA", ["shift"]), apertar("Tab", ["alt"])])
    assert.match((lerTeclas(t) as { motivo: string }).motivo, /Ctrl/);
});

test("tecla que o Electron não conhece é recusada com explicação", () => {
  assert.ok("motivo" in lerTeclas(apertar("IntlRo", ["ctrl", "alt"]))!);
});

test("na tela, como gente escreve", () => {
  assert.equal(porExtenso("Control+Alt+I"), "Ctrl + Alt + I");
  assert.equal(porExtenso("Control+Shift+Space"), "Ctrl + Shift + Espaço");
  assert.equal(porExtenso("F9"), "F9");
});
