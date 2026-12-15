import { test } from "node:test";
import assert from "node:assert/strict";
import { arquivosPara, comandosPara, lerComando } from "../src/comandos.ts";

const nomes = (t: string) => comandosPara(t).map((c) => c.nome);

test("a barra sozinha mostra todos, e as letras vão filtrando", () => {
  assert.deepEqual(nomes("/"), ["arquivos", "ler", "cnpj", "novo", "voz"]);
  assert.deepEqual(nomes("/L"), ["ler"]);
});

test("barra no meio da frase não abre a lista", () => {
  assert.deepEqual(nomes("confere 12/08"), []);
  assert.deepEqual(nomes("/ler "), []);
});

test("comando com arquivo separa o nome, mesmo com espaço nele", () => {
  const c = lerComando("/ler  Clientes de agosto.xlsx ");
  assert.equal(c?.comando.nome, "ler");
  assert.equal(c?.argumento, "Clientes de agosto.xlsx");
});

test("o que não é comando segue como mensagem", () => {
  assert.equal(lerComando("/lerdo"), null);
  assert.equal(lerComando("/xyz abc"), null);
  assert.equal(lerComando("lê a planilha"), null);
});

test("só sugere arquivo do tipo que o comando lê", () => {
  const { comando } = lerComando("/ler ")!;
  const tem = ["anexos/1/Clientes.xlsx", "guia.pdf", "base.CSV"];
  assert.deepEqual(arquivosPara(comando, "", tem), ["base.CSV", "anexos/1/Clientes.xlsx"]);
  assert.deepEqual(arquivosPara(comando, "cli", tem), ["anexos/1/Clientes.xlsx"]);
});

test("nome exato vem antes; depois o desta conversa; cópia de conversa antiga, por último", () => {
  const { comando } = lerComando("/ler ")!;
  const tem = ["anexos\\3fa\\nota.xlsx", "anexos\\9b1\\nota.xlsx", "nota.xlsx", "outra nota.xlsx"];
  assert.deepEqual(arquivosPara(comando, "nota.xlsx", tem, ["anexos/9b1/nota.xlsx"]), [
    "nota.xlsx", "anexos\\9b1\\nota.xlsx", "outra nota.xlsx", "anexos\\3fa\\nota.xlsx",
  ]);
});

test("não oferece .xls, que a IVE não abre", () => {
  const { comando } = lerComando("/ler ")!;
  assert.deepEqual(arquivosPara(comando, "", ["velha.xls"]), []);
});
