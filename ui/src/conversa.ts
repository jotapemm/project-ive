/**
 * A conversa, montada a partir dos eventos do servidor. Conta pura.
 *
 * A ilha e a janela são duas páginas, e nenhuma manda na outra: cada uma lê
 * os mesmos eventos e chega ao mesmo lugar. Uma pergunta respondida na ilha
 * some da janela porque a resposta também é um evento.
 */

import type * as api from "./api";
import { decidir } from "./cartoes.ts";
import { nomeDaFerramenta } from "./frases.ts";

export type Mensagem =
  | { tipo: "voce"; texto: string }
  | { tipo: "ive"; texto: string; meta: api.ResultadoTurno }
  | { tipo: "direto"; dados: unknown }
  | { tipo: "erro"; texto: string }
  | { tipo: "aviso"; texto: string }
  // O plano ganha `pergunta` quando espera aprovação, e `decisao` depois.
  | { tipo: "plano"; plano: api.Plano; pergunta?: api.Pergunta; decisao?: string; aprovado?: boolean }
  | { tipo: "pergunta"; pergunta: api.Pergunta; decisao?: string };

export type LinhaDoTerminal = {
  /** Segundos desde 1970. */
  t: number;
  tipo: "pedido" | "chamada" | "nota" | "decisao" | "erro" | "resposta";
  texto: string;
};

export type Conversa = {
  mensagens: Mensagem[];
  rodando: boolean;
  /** O que ela está fazendo, linha por linha, neste turno. */
  trilha: string[];
  /** A ferramenta em uso agora, e desde quando (segundos desde 1970). */
  usando: { nome: string; desde: number } | null;
  /** "9 de 13", contado pela ferramenta. Nem toda sabe contar. */
  andamento: { feitos: number; total: number; oque: string } | null;
  /** O último resultado em tabela. `n` muda a cada um: é como se sabe que é novo. */
  dados: { n: number; nome: string; resultado: unknown } | null;
  /** Tudo o que aconteceu na conversa, linha por linha, para quem acompanha. */
  terminal: LinhaDoTerminal[];
  /** Sobe a cada trabalho que ela reconhece: é a piscadinha. */
  lembradas: number;
  /** O plano aprovado que vale agora, e até onde ele andou. */
  plano: { passos: api.Passo[]; feitos: number[]; agora: number | null } | null;
  /** Sobe a cada trabalho que terminou bem: é o que faz ela sorrir. */
  terminados: number;
  /** Usou alguma ferramenta neste turno. */
  trabalhou: boolean;
  /** O próximo número de evento que falta ver. */
  proximo: number;
};

export const VAZIA: Conversa = {
  mensagens: [], rodando: false, trilha: [], usando: null, andamento: null, dados: null,
  terminal: [], lembradas: 0, plano: null, terminados: 0, trabalhou: false, proximo: 0,
};

/** Um turno acabou, por bem ou por mal. */
export const descansar = (c: Conversa): Conversa =>
  ({ ...c, rodando: false, usando: null, andamento: null, trilha: [] });

/** O evento em uma linha de terminal, ou nada se ele não diz nada de novo. */
function emLinha(e: api.Evento, c: Conversa): LinhaDoTerminal | null {
  const linha = (tipo: LinhaDoTerminal["tipo"], texto: string) => ({ t: e.t, tipo, texto });
  switch (e.tipo) {
    case "pedido": return linha("pedido", e.texto);
    case "lembrou": return linha("nota", `lembrou de um trabalho parecido: ${e.texto}`);
    case "trilha": {
      const t = e.texto.trim();
      return t.startsWith("→") ? linha("chamada", t.slice(1).trim())
        : linha("erro", t.replace(/^[✗⛔]\s*/u, ""));
    }
    case "ferramenta":
      return e.fase === "terminou" && c.usando
        ? linha("nota", `pronto em ${(e.t - c.usando.desde).toFixed(1).replace(".", ",")} s`) : null;
    case "pergunta": return linha("nota", "esperando a sua resposta");
    case "pergunta_respondida": return linha("decisao", e.aprovado ? "aprovado" : "recusado");
    case "resposta": return linha("resposta", e.resultado.resposta);
    case "erro": return linha("erro", e.texto);
    default: return null;
  }
}

export function aplicar(antes: Conversa, e: api.Evento): Conversa {
  if (e.n < antes.proximo) return antes; // a reconexão repetiu
  const linha = emLinha(e, antes);
  const c = {
    ...antes, proximo: e.n + 1, terminal: linha ? [...antes.terminal, linha] : antes.terminal,
  };
  const com = (m: Mensagem): Conversa => ({ ...c, mensagens: [...c.mensagens, m] });

  switch (e.tipo) {
    case "pedido":
      return { ...com({ tipo: "voce", texto: e.texto }), trilha: [], trabalhou: false };
    case "estado":
      if (e.estado === "pronta" || e.estado === "encerrada") return descansar(c);
      return { ...c, rodando: true };
    case "trilha":
      // O plano já chega como cartão: repetir em código só assusta.
      return e.texto.includes("propor_plano(") ? c : { ...c, trilha: [...c.trilha, e.texto] };
    case "ferramenta":
      return {
        ...c, trabalhou: true, andamento: null, plano: andar(c.plano, e),
        usando: e.fase === "comecou" ? { nome: e.nome, desde: e.t } : null,
      };
    case "andamento":
      return { ...c, andamento: { feitos: e.feitos, total: e.total, oque: e.oque } };
    case "dados":
      return { ...c, dados: { n: e.n, nome: e.nome, resultado: e.resultado } };
    case "lembrou":
      return { ...c, lembradas: c.lembradas + 1 };
    case "plano":
      return com({ tipo: "plano", plano: e.plano });
    case "pergunta": {
      const p = e.pergunta;
      if (p.categoria !== "plano") return com({ tipo: "pergunta", pergunta: p });
      // A pergunta do plano vira os botões do cartão que já chegou.
      const i = c.mensagens.map((m) => m.tipo === "plano" && !m.pergunta).lastIndexOf(true);
      if (i < 0) return com({ tipo: "plano", plano: p.plano!, pergunta: p });
      return { ...c, mensagens: c.mensagens.map((m, j) => (j === i ? { ...m, pergunta: p } as Mensagem : m)) };
    }
    case "pergunta_respondida": {
      const alvo = c.mensagens.filter((m) => m.tipo === "plano" && m.pergunta?.id === e.id).at(-1);
      return {
        ...c,
        // Sem sobrescrever: a tela em que a pessoa clicou já escreveu mais
        // que isso ("Aprovado passo a passo").
        mensagens: decidir(c.mensagens, e.id, e.aprovado ? "Aprovado." : "Recusado.", false),
        plano: alvo?.tipo === "plano" && e.aprovado
          ? { passos: alvo.plano.passos, feitos: [], agora: null }
          : c.plano,
      };
    }
    case "resposta": {
      const bem = c.trabalhou && e.resultado.status === "ok";
      return {
        ...com({ tipo: "ive", texto: e.resultado.resposta, meta: e.resultado }),
        terminados: c.terminados + (bem ? 1 : 0),
      };
    }
    case "erro":
      return com({ tipo: "erro", texto: e.texto });
  }
}

function andar(p: Conversa["plano"], e: { fase: string; passo: number | null }): Conversa["plano"] {
  if (!p || e.passo === null) return p;
  if (e.fase === "comecou") return { ...p, agora: e.passo };
  return { ...p, agora: null, feitos: [...new Set([...p.feitos, e.passo])] };
}

/** O cartão que espera a pessoa. Com um aberto, quem deve resposta é ela. */
export function pendenteDe(mensagens: Mensagem[]) {
  return mensagens
    .filter((m) => m.tipo === "plano" || m.tipo === "pergunta")
    .filter((m) => m.pergunta && !m.decisao)
    .at(-1);
}

/** O que aconteceu desde a última fala da pessoa. */
export function ultimoTurno(mensagens: Mensagem[]) {
  const turno = mensagens.slice(Math.max(0, mensagens.map((m) => m.tipo).lastIndexOf("voce")));
  const ultimo = (tipo: "voce" | "ive" | "erro") =>
    turno.filter((m) => m.tipo === tipo).map((m) => (m as { texto: string }).texto).at(-1);
  return { dito: ultimo("voce"), resposta: ultimo("ive"), erro: ultimo("erro") };
}

export type Estacao = "feito" | "agora" | "depois";

/** O plano aprovado como uma linha de quadradinhos. */
export function estacoes({ plano }: Pick<Conversa, "plano">): Estacao[] {
  return (plano?.passos ?? []).map((p) =>
    plano!.agora === p.numero ? "agora" : plano!.feitos.includes(p.numero) ? "feito" : "depois");
}

/** O que ela está fazendo, na língua do escritório, e a conta, se houver uma. */
export function fazendo({ plano, usando, andamento }: Pick<Conversa, "plano" | "usando" | "andamento">) {
  const passo = plano?.passos.find((p) => p.numero === plano.agora);
  return {
    texto: passo?.descricao ?? (usando ? nomeDaFerramenta(usando.nome) : null),
    conta: andamento ? `${andamento.feitos} de ${andamento.total} ${andamento.oque}` : null,
  };
}

/** Quantos passos a ilha mostra por inteiro. */
const NA_ILHA = 3;

/**
 * Dá para decidir isto na ilha? Só o que a pessoa consegue LER nela: ninguém
 * aprova o que não viu. O que saiu do plano vai sempre para a janela, onde
 * aparece o que a IVE ia fazer, por extenso.
 */
export function cabeNaIlha(p: api.Pergunta): boolean {
  if (p.categoria === "fora_do_plano") return false;
  // Mais de uma linha é uma lista, como a dos rascunhos: um destinatário que não
  // coube na faixa é um destinatário que ninguém leu.
  if (p.categoria !== "plano") return !p.resumo.includes("\n");
  const { passos, limites, precisa_do_usuario } = p.plano!;
  return passos.length > 0 && passos.length <= NA_ILHA && limites.length === 0
    && precisa_do_usuario.length === 0 && passos.every((x) => x.reversivel);
}
