/**
 * O que vai junto quando a pessoa anexa uma PASTA.
 *
 * Pasta de escritório tem de tudo: foto, atalho, instalador. Vai só o que a
 * IVE sabe ler, e o que ficou de fora é contado para ser dito na tela.
 */

/** Repete a lista do servidor (seguranca.EXTENSOES_PERMITIDAS). Aqui ela só
 *  filtra o seletor; quem recusa de verdade é o servidor. */
export const ACEITOS = [".xlsx", ".xls", ".csv", ".pdf", ".txt"];

/** Escolher "Documentos" por engano não pode mandar três mil arquivos. */
export const MAXIMO = 50;

type DaPasta = { name: string; webkitRelativePath: string };

export function escolherDaPasta<T extends DaPasta>(arquivos: T[], ocupados: string[]) {
  const lidos = arquivos.filter(
    // "~$" é a trava que o Excel deixa do lado do arquivo aberto.
    ({ name }) => !name.startsWith("~$") && ACEITOS.some((e) => name.toLowerCase().endsWith(e)),
  );

  // No servidor os anexos moram numa pasta só, e nome repetido SUBSTITUI.
  // Por isso jan/nota.pdf e fev/nota.pdf precisam chegar com nomes diferentes.
  const usados = new Set(ocupados.map((n) => n.toLowerCase()));
  const vao = lidos.slice(0, MAXIMO).map((arquivo) => {
    const pasta = arquivo.webkitRelativePath.split("/").at(-2) ?? "pasta";
    let nome = arquivo.name;
    for (let n = 1; usados.has(nome.toLowerCase()); n++)
      nome = n === 1 ? `${pasta} - ${arquivo.name}` : `${pasta} ${n} - ${arquivo.name}`;
    usados.add(nome.toLowerCase());
    return { arquivo, nome };
  });

  return { vao, fora: arquivos.length - lidos.length, sobraram: lidos.length - vao.length };
}
