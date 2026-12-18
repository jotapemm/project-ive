/**
 * O registro (SQLite) vira o que a tela mostra: a conversa, o terminal, o mapa
 * e a tabela. Conta pura.
 *
 * O registro guarda texto, e o que era grande pode estar cortado. Aqui nada
 * quebra por isso: o que não dá para ler aparece como foi guardado.
 */

import type { ChamadaDoRegistro, DecisaoDoRegistro, Plano, TurnoDoRegistro } from "./api";
import type { LinhaDoTerminal, Mensagem } from "./conversa";
import { nomeDaFerramenta } from "./frases.ts";
import { tabelaDe, type Tabela } from "./dados.ts";

const RECEITA = "(receita)";
const PLANO = "propor_plano";
const CORTE = /\.\.\. \[\+\d+ chars cortados\]$/;

function ler(json: string | null): unknown {
  try {
    return JSON.parse(json ?? "null");
  } catch {
    return undefined;
  }
}

/** Segundos desde 1970. O registro guarda a hora do computador, sem fuso. */
const hora = (momento: string | null) => (momento ? new Date(momento).getTime() / 1000 : 0);

/**
 * Chamadas e decisões na ordem em que aconteceram. Elas têm hora só até o
 * segundo; no empate vale a ordem natural: o plano é proposto, a pessoa
 * decide, e aí a ferramenta roda.
 */
type Passo = { chamada: ChamadaDoRegistro } | { decisao: DecisaoDoRegistro };
function passos(t: TurnoDoRegistro): Passo[] {
  const fila = [...t.decisoes], saida: Passo[] = [];
  const decidir = () => saida.push({ decisao: fila.shift()! });
  for (const chamada of t.chamadas) {
    if (chamada.ferramenta === PLANO) {
      saida.push({ chamada });
      if (fila[0]?.tipo === "plano") decidir(); // cada proposta tem a sua resposta
      continue;
    }
    while (fila.length && fila[0].tipo !== "plano" && fila[0].momento <= chamada.momento) decidir();
    saida.push({ chamada });
  }
  while (fila.length) decidir();
  return saida;
}

const NOME: Record<string, string> = {
  plano: "o plano", passo: "o passo", fora_do_plano: "o que estava fora do plano", mundo: "a ação",
};
function decidiu(d: DecisaoDoRegistro): string {
  const motivo = !d.aprovado && d.motivo ? `: ${d.motivo}` : "";
  return `Você ${d.aprovado ? "aprovou" : "recusou"} ${NOME[d.tipo] ?? d.tipo}${motivo}`;
}

/* --- a conversa --------------------------------------------------------- */

export function mensagensDe(turnos: TurnoDoRegistro[]): Mensagem[] {
  return turnos.flatMap((t): Mensagem[] => {
    const m: Mensagem[] = [{ tipo: "voce", texto: t.pedido }];
    for (const d of t.decisoes) {
      const plano = d.tipo === "plano" ? (ler(d.dados) as Plano | undefined) : undefined;
      if (plano?.passos) m.push({ tipo: "plano", plano, decisao: `${decidiu(d)}.` });
      else m.push({ tipo: "aviso", texto: `${decidiu(d)}.` });
    }
    if (t.resposta === null) return m;
    if (t.status === "erro") m.push({ tipo: "erro", texto: t.resposta.replace(/^ERRO: /, "") });
    else
      m.push({
        tipo: "ive", texto: t.resposta,
        meta: {
          resposta: t.resposta, execucao_id: t.id, status: t.status, motor: t.modelo ?? "",
          passos: t.chamadas.filter((c) => c.ferramenta !== RECEITA).length,
          tokens_in: t.tokens_in, tokens_out: t.tokens_out, cache_criacao: 0, cache_leitura: 0,
        },
      });
    return m;
  });
}

/* --- o terminal ---------------------------------------------------------- */

const curto = (s: string | null, n = 300) => ((s ?? "").length > n ? `${s!.slice(0, n)}…` : s ?? "");
export const duracao = (ms: number) =>
  (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);

export function terminalDe(turnos: TurnoDoRegistro[]): LinhaDoTerminal[] {
  return turnos.flatMap((t): LinhaDoTerminal[] => [
    { t: hora(t.iniciada_em), tipo: "pedido", texto: t.pedido },
    ...passos(t).flatMap((p): LinhaDoTerminal[] => {
      if ("decisao" in p)
        return [{ t: hora(p.decisao.momento), tipo: "decisao", texto: decidiu(p.decisao) }];
      const c = p.chamada, quando = hora(c.momento);
      if (c.ferramenta === RECEITA)
        return [{ t: quando, tipo: "nota", texto: "lembrou de um trabalho parecido" }];
      return [
        { t: quando, tipo: "chamada", texto: `${c.ferramenta}(${curto(c.entrada)})` },
        c.erro
          ? { t: quando, tipo: "erro", texto: c.erro }
          : { t: quando, tipo: "nota", texto: `pronto em ${duracao(c.ms ?? 0)}` },
      ];
    }),
    ...(t.resposta === null ? [] : [{
      t: hora(t.encerrada_em), texto: curto(t.resposta),
      tipo: t.status === "erro" ? "erro" as const : "resposta" as const,
    }]),
  ]);
}

/* --- o mapa --------------------------------------------------------------- */

export type No = {
  tipo: "pedido" | "lembranca" | "plano" | "decisao" | "ferramenta" | "resposta";
  titulo: string;
  estado: "certo" | "erro" | "recusado";
  ms?: number;
  /** O que aparece ao clicar. */
  detalhe: string;
};

function arrumar(json: string | null): string {
  const v = ler(json);
  return v === undefined || v === null ? json ?? "" : JSON.stringify(v, null, 2);
}

export function mapaDe(t: TurnoDoRegistro): No[] {
  const meio = passos(t).map((p): No => {
    if ("decisao" in p) {
      const d = p.decisao;
      return {
        tipo: "decisao", titulo: d.aprovado ? "Você aprovou" : "Você recusou",
        estado: d.aprovado ? "certo" : "recusado", detalhe: `${decidiu(d)}\n\n${d.resumo ?? ""}`.trim(),
      };
    }
    const c = p.chamada, plano = c.ferramenta === PLANO;
    if (c.ferramenta === RECEITA)
      return { tipo: "lembranca", titulo: "Lembrou", estado: "certo", detalhe: c.saida ?? "" };
    return {
      tipo: plano ? "plano" : "ferramenta",
      titulo: plano ? "Plano" : nomeDaFerramenta(c.ferramenta),
      estado: c.erro ? "erro" : "certo",
      // O tempo do plano inclui a pessoa lendo: não é trabalho dela.
      ms: plano ? undefined : c.ms ?? undefined,
      detalhe: `${c.ferramenta}\n\nPediu:\n${arrumar(c.entrada)}\n\n`
        + (c.erro ? `Erro:\n${c.erro}` : `Recebeu:\n${arrumar(c.saida)}`),
    };
  });
  const fim: No[] = t.resposta === null ? [] : [{
    tipo: "resposta",
    titulo: t.status === "erro" ? "Não deu certo" : t.status === "parado" ? "Parou" : "Respondeu",
    estado: t.status === "ok" ? "certo" : t.status === "parado" ? "recusado" : "erro",
    detalhe: t.resposta,
  }];
  return [{ tipo: "pedido", titulo: "Pedido", estado: "certo", detalhe: t.pedido }, ...meio, ...fim];
}

/* --- a tabela --------------------------------------------------------------- */

/** "cortada" = havia uma, mas o registro de antes não a guardava inteira. */
export function tabelaDoRegistro(turnos: TurnoDoRegistro[]): Tabela | "cortada" | null {
  for (const c of turnos.flatMap((t) => t.chamadas).reverse()) {
    if (c.erro || !c.saida) continue;
    const t = tabelaDe(c.ferramenta, ler(c.saida));
    if (t) return t;
    if (c.ferramenta === "preparar_envios" && CORTE.test(c.saida)) return "cortada";
  }
  return null;
}
