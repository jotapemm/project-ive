/**
 * O plano e as perguntas da IVE, na conversa.
 *
 * Antes de escrever, a IVE mostra o que entendeu e o que vai fazer. A
 * pessoa aprova, no modo escolhido na caixa, ou recusa dizendo por quê.
 * Depois de respondido, o cartão fica no histórico só para leitura, com a
 * decisão escrita embaixo.
 *
 * Os botões somem no primeiro clique: aprovar duas vezes seria pedir duas
 * vezes a mesma coisa ao servidor, e a segunda volta como erro. Se a
 * resposta não chegar (rede, servidor), eles voltam: sem isso a pergunta
 * ficaria pendurada, e só o PARAR a destravaria.
 */

import { useState } from "react";
import type * as api from "./api";

/** Devolve se a resposta chegou ao servidor. */
export type AoResponder = (
  aprovado: boolean,
  modo?: api.Modo,
  motivo?: string,
) => Promise<boolean>;

/*
 * Os dois jeitos de aprovar um plano. Não existe um terceiro que aprove
 * sozinho, e é de propósito: já vimos um modelo tentar marcar como conferido
 * um cliente sem e-mail, e quem segurou foi uma pessoa lendo o plano.
 */
export const MODOS: Record<api.Modo, { nome: string; ajuda: string }> = {
  automatico: {
    nome: "Acompanhar",
    ajuda: "Você aprova o plano, e a iVE segue. Se sair dele, ela para e pergunta.",
  },
  passo_a_passo: {
    nome: "Passo a passo",
    ajuda: "Você aprova o plano e dá mais um sim em cada passo.",
  },
};

const CATEGORIA: Record<api.Limite["categoria"], string> = {
  falta_mao: "falta a mão",
  falta_acesso: "falta acesso",
  fora_do_escopo: "fora do escopo",
};

export function CartaoPlano({
  plano,
  pergunta,
  decisao,
  modo,
  aoResponder,
}: {
  plano: api.Plano;
  /** Só existe quando o plano espera aprovação. Sem ela, o cartão só informa. */
  pergunta?: api.Pergunta;
  decisao?: string;
  /** O modo que está na caixa AGORA: vale o da hora do clique. */
  modo: api.Modo;
  aoResponder: AoResponder;
}) {
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [enviado, setEnviado] = useState(false);
  const aberta = !!pergunta && !decisao && !enviado;

  async function responder(aprovado: boolean) {
    setEnviado(true);
    const chegou = await aoResponder(
      aprovado,
      aprovado ? modo : undefined,
      aprovado ? undefined : motivo.trim(),
    );
    if (!chegou) setEnviado(false);
  }

  return (
    <div className={`balao cartao ${aberta ? "espera" : ""}`}>
      <h3>Plano</h3>
      <p className="entendimento">{plano.entendimento}</p>

      {plano.passos.length > 0 && (
        <ol className="passos">
          {plano.passos.map((p) => (
            <li key={p.numero}>
              <span>{p.descricao}</span>
              <code>
                {p.ferramenta}
                {p.alvo && ` · ${p.alvo}`}
                {p.faixa && ` [${p.faixa}]`}
              </code>
              {!p.reversivel && <span className="situacao">não dá para desfazer</span>}
            </li>
          ))}
        </ol>
      )}

      <p className="tamanho">Tamanho: {plano.tamanho}</p>

      {plano.limites.length > 0 && (
        <ul className="limites">
          {plano.limites.map((l, i) => (
            <li key={i} className="situacao">
              <b>{CATEGORIA[l.categoria]}:</b> {l.o_que}
            </li>
          ))}
        </ul>
      )}

      {plano.precisa_do_usuario.length > 0 && (
        <div className="precisa">
          <h4>Preciso de você</h4>
          <ul>
            {plano.precisa_do_usuario.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      {aberta && !recusando && (
        <>
          <div className="acoes">
            <button className="sim" onClick={() => responder(true)}>
              Aprovar
            </button>
            <button className="nao" onClick={() => setRecusando(true)}>
              Recusar
            </button>
          </div>
          <p className="modo-do-plano">
            <b>{MODOS[modo].nome}.</b> {MODOS[modo].ajuda}
            {/* Na voz não há caixa: o voz.css esconde. */}
            <span className="da-caixa"> Dá para trocar na caixa, embaixo.</span>
          </p>
        </>
      )}

      {aberta && recusando && (
        <div className="motivo">
          <textarea
            autoFocus
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="O que está errado — ou a resposta para o que eu preciso de você"
          />
          <div className="acoes">
            <button className="nao" onClick={() => responder(false)}>
              Recusar
            </button>
            <button onClick={() => setRecusando(false)}>Voltar</button>
          </div>
        </div>
      )}

      {decisao && <p className="decisao">{decisao}</p>}
    </div>
  );
}

const TITULO: Record<Exclude<api.Pergunta["categoria"], "plano">, string> = {
  passo: "Próximo passo",
  fora_do_plano: "Fora do plano",
  mundo: "Ação no mundo",
};

export function CartaoPergunta({
  pergunta,
  decisao,
  aoResponder,
}: {
  pergunta: api.Pergunta;
  decisao?: string;
  aoResponder: AoResponder;
}) {
  const [enviado, setEnviado] = useState(false);
  const aberta = !decisao && !enviado;
  const categoria = pergunta.categoria === "plano" ? "passo" : pergunta.categoria;

  async function responder(aprovado: boolean) {
    setEnviado(true);
    if (!(await aoResponder(aprovado))) setEnviado(false);
  }

  return (
    <div className={`balao cartao ${aberta ? "espera" : ""}`}>
      <h3>{TITULO[categoria]}</h3>
      {pergunta.passo && (
        <p className="entendimento">
          Passo {pergunta.passo.numero}: {pergunta.passo.descricao}
        </p>
      )}
      {categoria === "fora_do_plano" && (
        <p className="entendimento">
          A iVE quer escrever algo que o plano aprovado não cobre.
        </p>
      )}
      <code className="resumo">{pergunta.resumo}</code>

      {aberta && (
        <div className="acoes">
          <button className="sim" onClick={() => responder(true)}>
            Aprovar
          </button>
          <button className="nao" onClick={() => responder(false)}>
            Recusar
          </button>
        </div>
      )}

      {decisao && <p className="decisao">{decisao}</p>}
    </div>
  );
}
