/**
 * O resultado de uma ferramenta vira tabela. Conta pura.
 *
 * O nome é dados.ts e não tabela.ts porque, no Windows, "./Tabela" e "./tabela"
 * são o mesmo caminho.
 *
 * Os dados vêm do Python direto para cá, sem passar pelo texto do modelo: ele
 * é lento para escrever uma tabela, e erra número.
 */

export type Sinal = "certo" | "atencao" | "problema" | "neutro";
/** Verde, amarelo e vermelho só existem aqui, e sempre com o nome do lado. */
export const SITUACOES: Record<string, { nome: string; sinal: Sinal }> = {
  pronto: { nome: "pronto", sinal: "certo" },
  pix: { nome: "paga por PIX", sinal: "neutro" },
  sem_boleto: { nome: "sem boleto", sinal: "problema" },
  boleto_ilegivel: { nome: "boleto ilegível", sinal: "problema" },
  boleto_repetido: { nome: "boleto repetido", sinal: "atencao" },
  valor_diferente: { nome: "valor diferente", sinal: "atencao" },
  vencimento_diferente: { nome: "vencimento diferente", sinal: "atencao" },
  sem_email: { nome: "sem e-mail", sinal: "atencao" },
  boleto_sem_cliente: { nome: "boleto sem cliente", sinal: "atencao" },
};
const SEM_PENDENCIA = ["pronto", "pix"];
/** O motivo destas só repetiria o nome da situação. */
const SEM_MOTIVO = ["pix", "sem_email"];
/** O que precisa de alguém vem primeiro. */
const ORDEM: Sinal[] = ["problema", "atencao", "neutro", "certo"];

export const situacao = (s: string) =>
  SITUACOES[s] ?? { nome: s.replaceAll("_", " "), sinal: "neutro" as Sinal };

export type Coluna = { chave: string; titulo: string; numero?: boolean };
export type Linha = {
  id: string;
  celulas: Record<string, string>;
  situacao?: string;
  motivo?: string;
};
export type Tabela = {
  ferramenta: string;
  titulo: string;
  colunas: Coluna[];
  linhas: Linha[];
  /** [situação, quantas], na ordem em que aparecem na tabela. */
  contagem: [string, number][];
};

type Solto = Record<string, unknown>;
const ehLista = (v: unknown): v is Solto[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object");
const texto = (v: unknown) =>
  (v === null || v === undefined ? "" : Array.isArray(v) ? v.join(", ") : String(v));
const soONome = (caminho: string) => caminho.split(/[\\/]/).pop() ?? caminho;

const DE_ENVIOS: Coluna[] = [
  { chave: "cliente", titulo: "Cliente" },
  { chave: "emails", titulo: "E-mail" },
  { chave: "boleto", titulo: "Boleto" },
  { chave: "valor", titulo: "Valor", numero: true },
  { chave: "vencimento", titulo: "Vence", numero: true },
];

function contar(linhas: Linha[]): Tabela["contagem"] {
  const n = new Map<string, number>();
  for (const { situacao } of linhas) if (situacao) n.set(situacao, (n.get(situacao) ?? 0) + 1);
  return [...n];
}

/** Dois clientes com o mesmo nome não podem virar uma linha só. */
function comId(linhas: Omit<Linha, "id">[], chave: (l: Omit<Linha, "id">) => string): Linha[] {
  const vistos = new Map<string, number>();
  return linhas.map((l) => {
    const c = chave(l), vez = (vistos.get(c) ?? 0) + 1;
    vistos.set(c, vez);
    return { id: `${c}#${vez}`, ...l };
  });
}

export function tabelaDe(ferramenta: string, resultado: unknown): Tabela | null {
  if (!resultado || typeof resultado !== "object" || "erro" in resultado) return null;
  const r = resultado as Solto;

  if (ferramenta === "preparar_envios") {
    if (!ehLista(r.linhas)) return null;
    const sobras = ehLista(r.boletos_sem_cliente) ? r.boletos_sem_cliente : [];
    const linhas = comId([
      ...r.linhas.map((l) => ({
        celulas: Object.fromEntries(DE_ENVIOS.map(({ chave }) =>
          [chave, chave === "boleto" ? soONome(texto(l.boleto)) : texto(l[chave])])),
        situacao: texto(l.situacao),
        motivo: SEM_MOTIVO.includes(texto(l.situacao)) ? "" : texto(l.motivo),
      })),
      ...sobras.map((b) => ({
        celulas: { cliente: "", emails: "", boleto: soONome(texto(b.arquivo)), valor: "", vencimento: "" },
        situacao: "boleto_sem_cliente", motivo: texto(b.motivo),
      })),
    ], (l) => l.celulas.cliente || l.celulas.boleto)
      .sort((a, b) => ORDEM.indexOf(situacao(a.situacao!).sinal) - ORDEM.indexOf(situacao(b.situacao!).sinal));
    return {
      ferramenta, titulo: `Envios de ${texto(r.rotina)}, ${texto(r.competencia)}`,
      colunas: DE_ENVIOS, linhas, contagem: contar(linhas),
    };
  }

  const cruas = ferramenta === "ler_planilha" ? r.amostra
    : ferramenta === "filtrar_planilha" ? r.linhas : null;
  if (!ehLista(cruas)) return null;
  const chaves = Array.isArray(r.colunas) ? r.colunas.map(String) : Object.keys(cruas[0]);
  return {
    ferramenta,
    titulo: ferramenta === "ler_planilha"
      ? `As primeiras ${cruas.length} linhas, de ${texto(r.total_linhas)}`
      : `${texto(r.encontradas)} linhas encontradas${r.truncado ? `, as primeiras ${cruas.length}` : ""}`,
    colunas: chaves.map((c) => ({ chave: c, titulo: c })),
    linhas: cruas.map((l, i) => ({
      id: String(i), celulas: Object.fromEntries(chaves.map((c) => [c, texto(l[c])])),
    })),
    contagem: [],
  };
}

/** Quantas linhas pedem a atenção de alguém. */
export const pendencias = (t: Tabela | null): number =>
  (t?.contagem ?? []).reduce((n, [s, q]) => (SEM_PENDENCIA.includes(s) ? n : n + q), 0);

/** Quais linhas não estavam assim na vez anterior. A primeira vez não conta. */
export function mudadas(antes: Tabela | null, depois: Tabela): Set<string> {
  if (!antes || antes.ferramenta !== depois.ferramenta || !depois.contagem.length) return new Set();
  const era = new Map(antes.linhas.map((l) => [l.id, JSON.stringify(l)]));
  return new Set(depois.linhas.filter((l) => era.get(l.id) !== JSON.stringify(l)).map((l) => l.id));
}
