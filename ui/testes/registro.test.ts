/* O que está no registro vira conversa, terminal, mapa e tabela. É o mesmo
   caminho para a conversa de agora e para a de três meses atrás. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { TurnoDoRegistro } from "../src/api.ts";
import { mapaDe, mensagensDe, tabelaDoRegistro, terminalDe } from "../src/registro.ts";

const chamada = (ferramenta: string, resto = {}) =>
  ({ momento: "2026-12-18T10:00:05", ferramenta, entrada: "{}", saida: "{}", erro: null, ms: 1200, ...resto });
const turno = (resto: Partial<TurnoDoRegistro> = {}): TurnoDoRegistro => ({
  id: 1, iniciada_em: "2026-12-18T10:00:00", encerrada_em: "2026-12-18T10:01:30", pedido: "marca", resposta: "Feito.",
  status: "ok", modelo: "local", tokens_in: 10, tokens_out: 5, chamadas: [], decisoes: [], ...resto });
const PLANO = { entendimento: "marcar", passos: [], tamanho: "1", limites: [], precisa_do_usuario: [] };
const decisao = (resto = {}) => ({ momento: "2026-12-18T10:00:05", tipo: "plano", resumo: "marcar", aprovado: 1,
  motivo: "", dados: JSON.stringify(PLANO), ...resto });

test("a conversa volta como foi, com o plano e o que a pessoa decidiu", () => {
  const m = mensagensDe([turno({ decisoes: [decisao({ aprovado: 0, motivo: "coluna errada" })] })]);
  assert.deepEqual(m.map((x) => x.tipo), ["voce", "plano", "ive"]);
  const p = m[1] as Extract<(typeof m)[number], { tipo: "plano" }>;
  assert.equal(p.plano.entendimento, "marcar");
  assert.match(p.decisao!, /coluna errada/);
  assert.equal(p.pergunta, undefined); // sem botão: é só leitura
});

test("turno que deu erro ou não terminou se vê como tal", () => {
  assert.equal(mensagensDe([turno({ status: "erro", resposta: "ERRO: caiu" })]).at(-1)!.tipo, "erro");
  assert.equal(mensagensDe([turno({ status: "em_andamento", resposta: null, encerrada_em: null })]).length, 1);
});

test("o mapa segue a ordem, com a decisão antes do que ela liberou", () => {
  const nos = mapaDe(turno({
    chamadas: [chamada("(receita)", { saida: "lembrança" }), chamada("propor_plano"), chamada("ler_planilha"),
      chamada("escrever_celulas", { erro: "Excel fechado", momento: "2026-12-18T10:00:09" })],
    decisoes: [decisao()],
  }));
  assert.deepEqual(nos.map((n) => n.tipo), ["pedido", "lembranca", "plano", "decisao", "ferramenta", "ferramenta", "resposta"]);
  assert.equal(nos[4].ms, 1200);
  assert.equal(nos[5].estado, "erro");
  assert.match(nos[5].detalhe, /Excel fechado/);
});

test("dois planos no mesmo turno: cada um com a sua resposta", () => {
  const nos = mapaDe(turno({
    chamadas: [chamada("propor_plano"), chamada("propor_plano"), chamada("ler_planilha")],
    decisoes: [decisao({ aprovado: 0 }), decisao()],
  }));
  assert.deepEqual(nos.map((n) => `${n.tipo}/${n.estado}`),
    ["pedido/certo", "plano/certo", "decisao/recusado", "plano/certo", "decisao/certo", "ferramenta/certo", "resposta/certo"]);
});

test("trabalho ainda andando: o mapa para onde está", () => {
  const nos = mapaDe(turno({ status: "em_andamento", resposta: null, encerrada_em: null, chamadas: [chamada("ler_planilha")] }));
  assert.equal(nos.at(-1)!.tipo, "ferramenta");
});

test("o terminal tem hora, e o que falhou aparece marcado", () => {
  const l = terminalDe([turno({ chamadas: [chamada("ler_planilha", { erro: "não existe" })] })]);
  assert.equal(l[0].tipo, "pedido");
  assert.ok(l.every((x) => x.t > 0));
  assert.ok(l.some((x) => x.tipo === "erro" && /não existe/.test(x.texto)));
});

test("a última tabela da conversa volta; cortada, ela diz que não ficou", () => {
  const envios = { rotina: "x", competencia: "12/2026", linhas: [{ cliente: "Alfa", situacao: "pronto" }] };
  const boa = chamada("preparar_envios", { saida: JSON.stringify(envios) });
  const cortada = chamada("preparar_envios", { saida: JSON.stringify(envios).slice(0, 40) + "... [+900 chars cortados]" });
  const t = tabelaDoRegistro([turno({ chamadas: [boa] })]);
  assert.ok(t && t !== "cortada" && t.linhas.length === 1);
  assert.equal(tabelaDoRegistro([turno({ chamadas: [cortada] })]), "cortada");
  assert.equal(tabelaDoRegistro([turno()]), null);
});
