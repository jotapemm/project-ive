import { test } from "node:test";
import assert from "node:assert/strict";
import { luminancia, sobreAcento, TEMAS, textoPara } from "../src/tema.ts";

const contraste = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** A mesma conta do --acento no estilo.css: 74% do roxo, o resto é o texto. */
const acentoDo = (fundo: string) => {
  const canal = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const mistura = (i: number) => canal("#8257f5", i) * 0.74 + canal(textoPara(fundo), i) * 0.26;
  return "#" + [0, 1, 2].map((i) => Math.round(mistura(i)).toString(16).padStart(2, "0")).join("");
};

test("o texto do botão se lê em qualquer cor de fundo, não só nas prontas", () => {
  const cinzas = Array.from({ length: 16 }, (_, i) => "#" + (i * 17).toString(16).padStart(2, "0").repeat(3));
  const vivas = ["#8257f5", "#ff0000", "#00ff00", "#0000ff", "#ffcc00", "#00bcd4", "#e91e63"];
  for (const fundo of [...TEMAS.map((t) => t.fundo), ...cinzas, ...vivas]) {
    const c = contraste(acentoDo(fundo), sobreAcento(fundo));
    assert.ok(c >= 4.5, `${fundo}: ${c.toFixed(1)}`);
  }
});
