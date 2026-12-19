/* O resultado da ferramenta vira tabela na tela, sem passar pelo modelo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mudadas, pendencias, tabelaDe } from "../src/dados.ts";

const linha = (cliente: string, situacao: string, extra = {}) => ({
  cliente, emails: ["a@x.com"], boleto: "ALFA\\DEZEMBRO\\BOL HC122026 - ALFA.pdf",
  valor: "1.240,00", vencimento: "20/12/2026", situacao, motivo: "", ...extra });
const envios = (linhas: object[], sobras: object[] = []) => ({
  rotina: "compensacao", competencia: "12/2026", contagem: {}, linhas, boletos_sem_cliente: sobras });

test("a tabela de envios, com a contagem por situação", () => {
  const t = tabelaDe("preparar_envios", envios([linha("Alfa", "pronto"), linha("Beta", "pronto"),
    linha("Gama", "sem_boleto", { boleto: "", emails: [], motivo: "nenhum boleto do mês" })]))!;
  assert.match(t.titulo, /compensacao.*12\/2026/);
  // o que precisa de alguém vem primeiro
  assert.deepEqual(t.linhas.map((l) => l.celulas.cliente), ["Gama", "Alfa", "Beta"]);
  assert.equal(t.linhas[1].celulas.boleto, "BOL HC122026 - ALFA.pdf"); // só o nome; a pasta é ruído
  assert.equal(t.linhas[0].celulas.emails, "");
  assert.equal(t.linhas[0].motivo, "nenhum boleto do mês");
  assert.deepEqual(t.contagem, [["sem_boleto", 1], ["pronto", 2]]);
  assert.equal(pendencias(t), 1);
});

test("boleto que sobrou aparece, e conta como pendência", () => {
  const t = tabelaDe("preparar_envios",
    envios([linha("Alfa", "pronto")], [{ arquivo: "X\\BOL HC122026 - X.pdf", motivo: "nenhum cliente" }]))!;
  assert.equal(t.linhas[0].situacao, "boleto_sem_cliente");
  assert.equal(pendencias(t), 1);
});

test("motivo que só repete a situação não aparece duas vezes", () => {
  const t = tabelaDe("preparar_envios", envios([linha("Alfa", "pix", { motivo: "paga por PIX, sem boleto" })]))!;
  assert.equal(t.linhas[0].motivo, "");
});

test("PIX não é pendência: não tem boleto mesmo", () => {
  assert.equal(pendencias(tabelaDe("preparar_envios", envios([linha("Alfa", "pix")]))!), 0);
});

test("planilha lida e planilha filtrada também são tabela", () => {
  const lida = tabelaDe("ler_planilha", { total_linhas: 80, colunas: ["nome", "uf"], amostra: [{ nome: "Ana", uf: null }] })!;
  assert.match(lida.titulo, /1.*80/);
  assert.deepEqual(lida.colunas.map((c) => c.chave), ["nome", "uf"]);
  assert.equal(lida.linhas[0].celulas.uf, "");
  const filtrada = tabelaDe("filtrar_planilha", { encontradas: 1, truncado: false, linhas: [{ nome: "Ana" }] })!;
  assert.deepEqual(filtrada.contagem, []);
  assert.equal(filtrada.linhas.length, 1);
});

test("erro, vazio ou formato estranho: nenhuma tabela", () => {
  for (const r of [{ erro: "Coluna não existe" }, null, "texto", {}, { linhas: [] }, { linhas: "x" }])
    for (const nome of ["preparar_envios", "ler_planilha", "filtrar_planilha", "outra"])
      assert.equal(tabelaDe(nome, r), null, `${nome} ${JSON.stringify(r)}`);
});

test("pedida de novo, acende só quem mudou", () => {
  const antes = tabelaDe("preparar_envios", envios([linha("Alfa", "pronto"), linha("Beta", "sem_email")]))!;
  const depois = tabelaDe("preparar_envios", envios([linha("Alfa", "pronto"), linha("Beta", "pronto"), linha("Gama", "pix")]))!;
  assert.deepEqual([...mudadas(antes, depois)].map((i) => depois.linhas.find((l) => l.id === i)!.celulas.cliente).sort(), ["Beta", "Gama"]);
  assert.equal(mudadas(null, depois).size, 0); // a primeira vez não é mudança
  assert.equal(mudadas(antes, tabelaDe("ler_planilha", { total_linhas: 1, colunas: ["a"], amostra: [{ a: 1 }] })!).size, 0);
});

test("dois clientes com o mesmo nome são duas linhas", () => {
  const t = tabelaDe("preparar_envios", envios([linha("Alfa", "pronto"), linha("Alfa", "sem_boleto")]))!;
  assert.equal(new Set(t.linhas.map((l) => l.id)).size, 2);
});
