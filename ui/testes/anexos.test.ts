import { test } from "node:test";
import assert from "node:assert/strict";
import { escolherDaPasta, MAXIMO } from "../src/anexos.ts";

const arq = (caminho: string) => ({
  name: caminho.split("/").pop()!,
  webkitRelativePath: caminho,
});
const nomes = (caminhos: string[], ocupados: string[] = []) =>
  escolherDaPasta(caminhos.map(arq), ocupados).vao.map((v) => v.nome);

test("da pasta só vai o que a IVE lê, e conta o que ficou de fora", () => {
  const r = escolherDaPasta(
    ["Ago/a.xlsx", "Ago/foto.PNG", "Ago/b.PDF", "Ago/sem_extensao"].map(arq), []);
  assert.deepEqual(r.vao.map((v) => v.nome), ["a.xlsx", "b.PDF"]);
  assert.equal(r.fora, 2);
});

test("nome repetido em subpastas não apaga o outro", () => {
  assert.deepEqual(
    nomes(["Notas/jan/nota.pdf", "Notas/fev/nota.pdf"]),
    ["nota.pdf", "fev - nota.pdf"],
  );
});

test("maiúscula diferente é o mesmo arquivo no Windows", () => {
  assert.equal(nomes(["N/jan/Nota.pdf", "N/fev/nota.PDF"]).length, 2);
  assert.equal(
    new Set(nomes(["N/jan/Nota.pdf", "N/fev/nota.PDF"]).map((n) => n.toLowerCase())).size, 2);
});

test("o nome trocado também pode estar ocupado", () => {
  const r = nomes(["N/a/x.pdf", "N/b/x.pdf", "N/c/a/x.pdf", "N/d/a/x.pdf"]);
  assert.equal(new Set(r).size, 4, r.join(" | "));
});

test("não passa por cima do que já está anexado", () => {
  assert.deepEqual(nomes(["Ago/a.xlsx"], ["A.xlsx"]), ["Ago - a.xlsx"]);
});

test("a trava do Excel aberto (~$) não é planilha", () => {
  assert.deepEqual(nomes(["Ago/~$a.xlsx", "Ago/a.xlsx"]), ["a.xlsx"]);
});

test("pasta enorme para no limite e diz quantos sobraram", () => {
  const r = escolherDaPasta(
    Array.from({ length: MAXIMO + 3 }, (_, i) => arq(`G/${i}.pdf`)), []);
  assert.equal(r.vao.length, MAXIMO);
  assert.equal(r.sobraram, 3);
});
