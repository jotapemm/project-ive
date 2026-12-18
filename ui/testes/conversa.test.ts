/*
 * Os eventos do servidor viram a conversa. A ilha e a janela fazem esta mesma
 * conta, cada uma por si: se ela for igual, as duas telas são iguais.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Evento, Pergunta, Plano } from "../src/api.ts";
import { aplicar, cabeNaIlha, estacoes, pendenteDe, VAZIA, type Conversa } from "../src/conversa.ts";

type SemNumero = Evento extends infer E ? (E extends Evento ? Omit<E, "n"> : never) : never;
const tocar = (...es: SemNumero[]): Conversa =>
  es.reduce((c, e, n) => aplicar(c, { n, ...e } as Evento), VAZIA);

const passo = (numero: number, ferramenta = "ler_planilha") =>
  ({ numero, descricao: `passo ${numero}`, ferramenta, alvo: "a.xlsx", faixa: "", reversivel: true });
const plano = (n: number, resto: Partial<Plano> = {}): Plano => ({
  entendimento: "marcar", tamanho: "8 linhas", limites: [], precisa_do_usuario: [],
  passos: Array.from({ length: n }, (_, i) => passo(i + 1)), ...resto });
const pergunta = (p: Partial<Pergunta> = {}): Pergunta =>
  ({ id: 1, categoria: "plano", resumo: "", passo: null, plano: plano(2), ...p });
const resposta = (status = "ok") =>
  ({ tipo: "resposta", resultado: { resposta: "Feito.", status } }) as SemNumero;

test("um turno simples, do pedido à resposta", () => {
  const c = tocar({ tipo: "pedido", texto: "oi" }, { tipo: "estado", estado: "rodando" });
  assert.equal(c.rodando, true);
  assert.deepEqual(c.mensagens, [{ tipo: "voce", texto: "oi" }]);
  const fim = [resposta(), { tipo: "estado", estado: "pronta" } as SemNumero]
    .reduce((x, e, i) => aplicar(x, { n: 2 + i, ...e } as Evento), c);
  assert.equal(fim.rodando, false);
  assert.equal(fim.mensagens.at(-1)!.tipo, "ive");
});

test("chegar depois dá na mesma: ler do zero ou acompanhar ao vivo", () => {
  const todos: SemNumero[] = [
    { tipo: "pedido", texto: "marca" }, { tipo: "estado", estado: "rodando" },
    { tipo: "trilha", texto: "→ ler" }, { tipo: "plano", plano: plano(2) },
    { tipo: "estado", estado: "esperando_voce" }, { tipo: "pergunta", pergunta: pergunta() },
  ];
  const aoVivo = tocar(...todos);
  // reconectou e recebeu tudo de novo: evento já visto não conta duas vezes
  const repetido = todos.reduce((c, e, n) => aplicar(c, { n, ...e } as Evento), aoVivo);
  assert.deepEqual(repetido, aoVivo);
  assert.equal(aoVivo.mensagens.length, 2); // o pedido e UM cartão, já com os botões
});

test("respondida na outra tela, a pergunta some desta", () => {
  const c = tocar({ tipo: "plano", plano: plano(2) }, { tipo: "pergunta", pergunta: pergunta() });
  assert.equal(pendenteDe(c.mensagens)?.pergunta?.id, 1);
  const d = aplicar(c, { n: 2, tipo: "pergunta_respondida", id: 1, aprovado: true });
  assert.equal(pendenteDe(d.mensagens), undefined);
});

test("as estações andam com as ferramentas, e só depois do sim", () => {
  const antes = tocar({ tipo: "plano", plano: plano(3) }, { tipo: "pergunta", pergunta: pergunta({ plano: plano(3) }) });
  assert.deepEqual(estacoes(antes), []);
  let c = aplicar(antes, { n: 2, tipo: "pergunta_respondida", id: 1, aprovado: true });
  assert.deepEqual(estacoes(c), ["depois", "depois", "depois"]);
  c = aplicar(c, { n: 3, tipo: "ferramenta", nome: "ler_planilha", fase: "comecou", passo: 1 });
  assert.deepEqual(estacoes(c), ["agora", "depois", "depois"]);
  c = aplicar(c, { n: 4, tipo: "ferramenta", nome: "ler_planilha", fase: "terminou", passo: 1 });
  assert.deepEqual(estacoes(c), ["feito", "depois", "depois"]);
  // ferramenta fora do plano (uma leitura a mais) não mexe nas estações
  c = aplicar(c, { n: 5, tipo: "ferramenta", nome: "x", fase: "comecou", passo: null });
  assert.deepEqual(estacoes(c), ["feito", "depois", "depois"]);
  assert.equal(c.ferramenta, true);
});

test("plano recusado não vira linha de estações", () => {
  const c = tocar({ tipo: "plano", plano: plano(2) }, { tipo: "pergunta", pergunta: pergunta() },
    { tipo: "pergunta_respondida", id: 1, aprovado: false });
  assert.deepEqual(estacoes(c), []);
});

test("só conta como trabalho terminado o que usou ferramenta e deu certo", () => {
  const uso = { tipo: "ferramenta", nome: "x", fase: "terminou", passo: null } as SemNumero;
  assert.equal(tocar({ tipo: "pedido", texto: "oi" }, resposta()).terminados, 0);
  assert.equal(tocar({ tipo: "pedido", texto: "lê" }, uso, resposta()).terminados, 1);
  assert.equal(tocar({ tipo: "pedido", texto: "lê" }, uso, resposta("parado")).terminados, 0);
});

test("na ilha só se aprova o que dá para ler nela", () => {
  assert.equal(cabeNaIlha(pergunta({ plano: plano(3) })), true);
  assert.equal(cabeNaIlha(pergunta({ plano: plano(4) })), false);
  assert.equal(cabeNaIlha(pergunta({ plano: plano(0) })), false);
  assert.equal(cabeNaIlha(pergunta({ plano: plano(2, { limites: [{ o_que: "x", categoria: "falta_mao" }] }) })), false);
  assert.equal(cabeNaIlha(pergunta({ plano: plano(2, { precisa_do_usuario: ["x"] }) })), false);
  const semVolta = plano(1);
  semVolta.passos[0].reversivel = false;
  assert.equal(cabeNaIlha(pergunta({ plano: semVolta })), false);
  assert.equal(cabeNaIlha(pergunta({ categoria: "passo", plano: null, passo: passo(1) })), true);
  assert.equal(cabeNaIlha(pergunta({ categoria: "mundo", plano: null })), true);
  assert.equal(cabeNaIlha(pergunta({ categoria: "fora_do_plano", plano: null })), false);
});
