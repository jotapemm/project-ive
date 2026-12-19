/**
 * A tabela do que a IVE conferiu. Só leitura: quem muda a planilha é a pessoa,
 * ou a IVE com um plano aprovado.
 */

import { useEffect, useRef, useState } from "react";
import { mudadas, situacao, type Coluna, type Linha, type Tabela as Dados } from "./dados.ts";

const ACESA = 4000; // ms com a linha que mudou acesa

/** O quadradinho de situação, com o nome dela do lado. */
export function Sinal({ de, quantas }: { de: string; quantas?: number }) {
  const { nome, sinal } = situacao(de);
  return (
    <span className={`sinal ${sinal}`}>
      {quantas !== undefined && <b>{quantas}</b>} {nome}
    </span>
  );
}

/** Os filtros por situação. Clicar no que já está ligado volta a mostrar tudo. */
export function Filtros({ contagem, filtro, aoFiltrar }: {
  contagem: Dados["contagem"];
  filtro: string | null;
  aoFiltrar: (s: string | null) => void;
}) {
  return (
    <div className="filtros" role="group" aria-label="Filtrar por situação">
      {contagem.map(([s, n]) => (
        <button key={s} aria-pressed={filtro === s} onClick={() => aoFiltrar(filtro === s ? null : s)}>
          <Sinal de={s} quantas={n} />
        </button>
      ))}
    </div>
  );
}

export function Tabela({ dados, filtro, aoFiltrar }: {
  dados: Dados;
  filtro: string | null;
  aoFiltrar: (s: string | null) => void;
}) {
  const antes = useRef<Dados | null>(null);
  const [acesas, setAcesas] = useState<Set<string>>(new Set());
  useEffect(() => {
    const novas = mudadas(antes.current, dados);
    antes.current = dados;
    setAcesas(novas);
    if (!novas.size) return;
    const id = setTimeout(() => setAcesas(new Set()), ACESA);
    return () => clearTimeout(id);
  }, [dados]);

  const linhas = filtro ? dados.linhas.filter((l) => l.situacao === filtro) : dados.linhas;
  const comSituacao = dados.contagem.length > 0;
  // A situação vem logo depois de quem é. No fim, ela ficava atrás da rolagem,
  // e é a resposta da tabela.
  const [quem, ...resto] = dados.colunas;
  const titulo = (c: Coluna) => <th key={c.chave} className={c.numero ? "numero" : ""}>{c.titulo}</th>;
  const celula = (l: Linha) => (c: Coluna) => (
    <td key={c.chave} className={c.numero ? "numero" : ""} title={l.celulas[c.chave]}>
      {l.celulas[c.chave] || <span className="falta">–</span>}
    </td>
  );
  return (
    <div className="aba-tabela">
      <header>
        <h2>{dados.titulo}</h2>
        {comSituacao && <Filtros contagem={dados.contagem} filtro={filtro} aoFiltrar={aoFiltrar} />}
      </header>
      {/* tabIndex: sem mouse, é o foco que deixa rolar */}
      <div className="rolavel" tabIndex={0} role="region" aria-label={dados.titulo}>
        <table>
          <thead>
            <tr>
              {titulo(quem)}
              {comSituacao && <th>Situação</th>}
              {resto.map(titulo)}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.id} className={acesas.has(l.id) ? "acesa" : ""}>
                {celula(l)(quem)}
                {comSituacao && (
                  <td className="situacao-da-linha">
                    <Sinal de={l.situacao ?? ""} />
                    {l.motivo && <small>{l.motivo}</small>}
                  </td>
                )}
                {resto.map(celula(l))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
