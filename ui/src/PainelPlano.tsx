/**
 * À direita: em que pé está o trabalho. A contagem do que foi conferido e o
 * plano aprovado, como uma linha de estações com a de agora acesa.
 *
 * Não se aprova nada aqui. Isso é no cartão, dentro da conversa, onde o plano
 * aparece inteiro.
 */

import { useEffect, useRef } from "react";
import { olharPara } from "./cara";
import { estacoes, fazendo, type Conversa } from "./conversa";
import { Filtros } from "./Tabela";
import { pendencias, type Tabela } from "./dados.ts";

export function PainelPlano({ conversa, tabela, filtro, aoFiltrar, aoParar }: {
  conversa: Pick<Conversa, "plano" | "usando" | "andamento" | "rodando">;
  tabela: Tabela | null;
  filtro: string | null;
  aoFiltrar: (s: string | null) => void;
  /** Sem ela, não há o que parar: é uma conversa antiga, ou está tudo parado. */
  aoParar?: () => void;
}) {
  const { plano } = conversa;
  const linha = estacoes(conversa), conta = fazendo(conversa).conta;
  const agora = useRef<HTMLLIElement>(null);
  // Ela olha para a estação que acabou de acender.
  useEffect(() => {
    const r = agora.current?.getBoundingClientRect();
    if (r?.width) olharPara(r.left + 20, r.top + r.height / 2);
  }, [plano?.agora]);

  const comContagem = tabela && tabela.contagem.length > 0 ? tabela : null;
  const prontos = comContagem?.contagem.find(([s]) => s === "pronto")?.[1] ?? 0;
  const faltam = pendencias(tabela);
  return (
    <div className="painel-plano">
      {comContagem && (
        <section>
          <p className="numerao">
            <b>{prontos}</b>
            <span>{prontos === 1 ? "pronto" : "prontos"}{faltam > 0 && <><br />{faltam} para você olhar</>}</span>
          </p>
          <Filtros contagem={comContagem.contagem} filtro={filtro} aoFiltrar={aoFiltrar} />
        </section>
      )}
      {plano && (
        <section>
          <h2>Plano aprovado</h2>
          <ol className="passos vivos">
            {plano.passos.map((p, i) => (
              <li key={p.numero} className={linha[i]} ref={linha[i] === "agora" ? agora : undefined}
                aria-current={linha[i] === "agora" ? "step" : undefined}>
                <span>{p.descricao}</span>
                {linha[i] === "agora" && conta && <small>{conta}</small>}
                {linha[i] === "feito" && <small>feito</small>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {aoParar && <button className="parar-plano" onClick={aoParar}><i className="quadrado" />Parar</button>}
    </div>
  );
}
