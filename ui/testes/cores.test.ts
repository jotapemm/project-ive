/* As cores da iPEX, lidas do próprio estilo.css. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/estilo.css", import.meta.url), "utf8");
const cor = (nome: string) => {
  const achou = css.match(new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})\\b`, "i"));
  assert.ok(achou, `falta --${nome}`);
  return achou[1].toLowerCase();
};
const luz = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luz(cor(a)), luz(cor(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("são as cores do manual da iPEX", () => {
  assert.deepEqual(["fundo", "texto", "roxo", "roxo-texto"].map(cor),
    ["#050509", "#f2f2f7", "#8257f5", "#a08cff"]);
});

test("todo texto se lê no fundo em que aparece", () => {
  for (const texto of ["texto", "fraco", "apagado", "roxo-texto"])
    for (const fundo of ["fundo", "painel", "item"])
      assert.ok(contraste(texto, fundo) >= 4.5, `${texto} em ${fundo}: ${contraste(texto, fundo).toFixed(2)}`);
  assert.ok(contraste("fundo", "texto") >= 4.5);
});
