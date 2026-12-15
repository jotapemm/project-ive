/**
 * Os comandos de barra da caixa.
 *
 * Os que têm `ferramenta` rodam a automação direto, sem modelo: é na hora,
 * de graça, e não entra na memória da conversa. Para criar um comando novo
 * desse tipo, basta uma linha aqui.
 */

export type Comando = {
  nome: string;
  ajuda: string;
  ferramenta?: string;
  /** Só para os que pedem um arquivo: quais tipos ele lê. */
  extensoes?: string[];
};

export const COMANDOS: Comando[] = [
  { nome: "arquivos", ajuda: "Ver os arquivos que a IVE enxerga", ferramenta: "listar_arquivos" },
  {
    nome: "ler",
    ajuda: "Espiar as primeiras linhas de uma planilha",
    ferramenta: "ler_planilha",
    extensoes: [".xlsx", ".csv"],
  },
  {
    nome: "cnpj",
    ajuda: "Achar os CNPJs de um PDF",
    ferramenta: "extrair_cnpj_do_pdf",
    extensoes: [".pdf"],
  },
  { nome: "novo", ajuda: "Começar uma conversa nova" },
  { nome: "voz", ajuda: "Conversar falando" },
];

/** Os comandos que combinam com o que foi digitado até agora. */
export function comandosPara(texto: string): Comando[] {
  const digitado = /^\/(\S*)$/.exec(texto)?.[1].toLowerCase();
  return digitado === undefined ? [] : COMANDOS.filter((c) => c.nome.startsWith(digitado));
}

/** "/ler clientes.xlsx" → o comando e o arquivo. Null = é mensagem comum. */
export function lerComando(texto: string): { comando: Comando; argumento: string } | null {
  const partes = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(texto.trimStart());
  const comando = COMANDOS.find((c) => c.nome === partes?.[1].toLowerCase());
  return comando ? { comando, argumento: (partes?.[2] ?? "").trim() } : null;
}

// O servidor no Windows lista com "\\" e devolve o anexo com "/".
const igualar = (caminho: string) => caminho.replaceAll("\\", "/").toLowerCase();

/**
 * Os arquivos que o comando sabe ler e que combinam com a busca, do mais
 * provável ao menos: o Enter pega o primeiro, e abrir a cópia que sobrou de
 * uma conversa antiga mostraria o arquivo errado sem ninguém notar.
 *
 * daqui: os caminhos anexados NESTA conversa.
 */
export function arquivosPara(
  comando: Comando, busca: string, arquivos: string[], daqui: string[] = [],
): string[] {
  const procurado = igualar(busca);
  const desta = new Set(daqui.map(igualar));
  const ordem = (a: string) => {
    const nome = igualar(a);
    if (nome === procurado) return 0;
    if (desta.has(nome)) return 1;
    return nome.startsWith("anexos/") ? 3 : 2;
  };
  return arquivos
    .filter((a) => {
      const nome = igualar(a);
      return comando.extensoes?.some((e) => nome.endsWith(e)) && nome.includes(procurado);
    })
    .sort((a, b) => ordem(a) - ordem(b));
}
