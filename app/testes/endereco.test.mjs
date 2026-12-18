/*
 * O endereço da tela. A pergunta destes testes: dá para tirar do disco um
 * arquivo que não é da interface? A resposta tem que ser não.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { destino, navegacao, ORIGEM } from "../endereco.mjs";

const DIST = "C:\\Área de Trabalho\\.IVE\\project ive\\ui\\dist";
const ir = (caminho) => destino(`${ORIGEM}${caminho}`, DIST);

test("a raiz é a página", () => {
  assert.deepEqual(ir("/"), { tipo: "arquivo", caminho: `${DIST}\\index.html` });
  assert.deepEqual(ir("/?q=oi"), { tipo: "arquivo", caminho: `${DIST}\\index.html` });
});

test("arquivo da interface, com espaço e acento", () => {
  assert.deepEqual(ir("/assets/main.js"),
    { tipo: "arquivo", caminho: `${DIST}\\assets\\main.js` });
  assert.deepEqual(ir("/assets/%C3%A1%20b.woff2"),
    { tipo: "arquivo", caminho: `${DIST}\\assets\\á b.woff2` });
});

test("/api vai para o Python, com a pergunta junto", () => {
  assert.deepEqual(ir("/api/saude"), { tipo: "api", rota: "/saude" });
  assert.deepEqual(ir("/api/sessoes/1/eventos?desde=3"),
    { tipo: "api", rota: "/sessoes/1/eventos?desde=3" });
});

test("/_app é da própria casca", () => {
  assert.deepEqual(ir("/_app/estado"), { tipo: "casca", nome: "estado" });
});

for (const torto of ["/../.env", "/..%5c.env", "/%2e%2e/.env", "/..%2f..%2f.env", "/%",
  "/C:/Windows/win.ini", "/%5c%5cservidor%5cpasta", "/a%00.js", "/index.html:fluxo",
  "/assets/..%5c..%5c..%5c.env"]) {
  test(`nada sai por ${torto}`, () => {
    const d = ir(torto);
    // O próprio URL resolve "/../.env" para "/.env", que é dentro da pasta
    // da interface e não existe lá. O que não pode é sair dela.
    if (d.tipo === "arquivo") assert.equal(d.caminho, `${DIST}\\.env`);
    else assert.equal(d.tipo, "nada");
  });
}

test("outra origem não é atendida", () => {
  assert.equal(destino("ive-app://outra/index.html", DIST).tipo, "nada");
  assert.equal(destino("nem url", DIST).tipo, "nada");
});

test("para onde a tela pode ir", () => {
  assert.equal(navegacao(`${ORIGEM}/`), "fica");
  assert.equal(navegacao("https://github.com/jotapemm"), "navegador");
  for (const u of ["ive-app://tela.mau/", "http://exemplo.com", "file:///C:/x",
    "javascript:alert(1)", "ms-settings:", "", "nada"])
    assert.equal(navegacao(u), "recusa", u);
});
