/**
 * O resultado de um comando de barra, em forma de gente ler.
 *
 * Estes dados não passaram pelo modelo: são o que a automação devolveu. Por
 * isso o rodapé avisa que a IVE não os leu, senão a pessoa perguntaria "e
 * então?" e ela não saberia do que se trata.
 */

type Linha = Record<string, unknown>;
type Dados = {
  arquivos?: { nome: string; kb: number }[];
  colunas?: string[];
  amostra?: Linha[];
  total_linhas?: number;
  cnpjs?: string[];
};

const cnpj = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

export function Direto({ dados }: { dados: unknown }) {
  return (
    <div className="balao direto">
      <Corpo dados={dados as Dados} />
      <span className="etiqueta">Consulta rápida. Não entra na memória da conversa.</span>
    </div>
  );
}

function Corpo({ dados }: { dados: Dados }) {
  if (dados.arquivos)
    return dados.arquivos.length === 0 ? (
      <p>Nenhum arquivo por enquanto. Anexe um pelo botão de mais.</p>
    ) : (
      <ul className="arquivos">
        {dados.arquivos.map((a) => (
          <li key={a.nome}>
            <span>{a.nome}</span>
            <span>{a.kb.toLocaleString("pt-BR")} KB</span>
          </li>
        ))}
      </ul>
    );

  if (dados.colunas && dados.amostra)
    return (
      <>
        <p>
          {dados.total_linhas} linhas. As primeiras {dados.amostra.length}:
        </p>
        {/* tabIndex: sem mouse, é o foco que deixa rolar a tabela larga */}
        <div className="rolavel" tabIndex={0} role="region" aria-label="Amostra da planilha">
          <table>
            <thead>
              <tr>{dados.colunas.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {dados.amostra.map((l, i) => (
                <tr key={i}>{dados.colunas!.map((c) => <td key={c}>{String(l[c] ?? "")}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );

  if (dados.cnpjs)
    return (
      <>
        {dados.cnpjs.map((c) => <p key={c} className="cnpj">{cnpj(c)}</p>)}
        {dados.cnpjs.length === 0 && (
          <p>Não achei CNPJ neste PDF. Se ele for uma imagem escaneada, eu ainda não consigo ler.</p>
        )}
        {dados.cnpjs.length > 1 && <p>Mais de um: costuma ser quem recebe e quem paga.</p>}
      </>
    );

  return <pre>{JSON.stringify(dados, null, 2)}</pre>;
}
