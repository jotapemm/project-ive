/**
 * A barra da esquerda: a marca, o que começa uma conversa, a conversa atual
 * e, embaixo, os ajustes e quem está usando.
 *
 * Recolhida, ela vira uma coluna de ícones. Numa janela estreita já nasce
 * assim.
 */

import { useState } from "react";
import type * as api from "./api";
import { AjustesDaIlha } from "./AjustesDaIlha";
import { casca } from "./casca";
import { amostra } from "./frases";
import { Marca } from "./Marca";
import { Traco } from "./Traco";
import type { Preferencias } from "./voz";
import "./barra.css";

const LINHAS = "M4 7h16M4 12h16M4 17h16";
const CONTROLES = "M4 8h9M19 8h1M4 16h1M11 16h9M16 5v6M8 13v6";

export function Barra({
  saude, nome, atual, vozPref, aoTrocarNome, aoLimpar, aoTrocarVoz, aoFalar,
}: {
  saude: api.Saude | null;
  nome: string;
  /** O primeiro pedido da conversa aberta, se houver uma. */
  atual?: string;
  vozPref: Preferencias;
  aoTrocarNome: (n: string) => void;
  aoLimpar: () => void;
  aoTrocarVoz: (p: Preferencias) => void;
  aoFalar: (texto: string) => void;
}) {
  const [recolhida, setRecolhida] = useState(() => matchMedia("(max-width: 760px)").matches);
  const [ajustando, setAjustando] = useState(false);

  return (
    <aside className={`barra ${recolhida ? "recolhida" : ""}`}>
      <header>
        <Marca altura={24} />
        <button
          className="botao-barra"
          onClick={() => {
            setRecolhida(!recolhida);
            setAjustando(false);
          }}
          aria-expanded={!recolhida}
          aria-label={recolhida ? "Expandir a barra" : "Recolher a barra"}
          title={recolhida ? "Expandir a barra" : "Recolher a barra"}
        >
          <Traco d={LINHAS} />
        </button>
      </header>

      <button
        className="linha novo"
        onClick={aoLimpar}
        title="Começar uma conversa nova"
        /* O preenchimento nasce ONDE O MOUSE ENTROU. O JS só anota o ponto;
           quem cresce o círculo é a transição, no barra.css. */
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
          e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
        }}
      >
        <span className="icone-mais" aria-hidden />
        <span>Novo</span>
      </button>

      <div className="rolagem">
        {atual && (
          <>
            <h2>Conversas</h2>
            <p className="conversa-atual" aria-current="true" title={atual}><span>{atual}</span></p>
          </>
        )}
      </div>

      <footer>
        {ajustando && !recolhida && (
          <div className="paineis">
            {casca && <AjustesDaIlha casca={casca} />}
            <Ajustes saude={saude} pref={vozPref} aoTrocar={aoTrocarVoz} aoFalar={aoFalar} />
          </div>
        )}
        <button
          className={`linha ${ajustando ? "aberta" : ""}`}
          onClick={() => {
            setAjustando(recolhida || !ajustando);
            setRecolhida(false);
          }}
          aria-expanded={ajustando}
          title="Ajustes"
        >
          <Traco d={CONTROLES} />
          <span>Ajustes</span>
        </button>
        <Pessoa nome={nome} aoTrocar={aoTrocarNome} />
      </footer>
    </aside>
  );
}

/** Quem está usando. Clicar troca o nome ali mesmo: Enter guarda, Esc desiste. */
function Pessoa({ nome, aoTrocar }: { nome: string; aoTrocar: (n: string) => void }) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const avatar = (
    <span className="avatar" aria-hidden>
      {(nome[0] ?? "").toUpperCase()}
    </span>
  );

  if (rascunho === null)
    return (
      <button className="linha" onClick={() => setRascunho(nome)} title="Trocar o nome">
        {avatar}
        <span>{nome}</span>
      </button>
    );

  return (
    <form
      className="linha"
      onSubmit={(e) => {
        e.preventDefault();
        if (rascunho.trim()) aoTrocar(rascunho);
        setRascunho(null);
      }}
    >
      {avatar}
      <input
        autoFocus
        value={rascunho}
        onChange={(e) => setRascunho(e.target.value)}
        onBlur={() => setRascunho(null)}
        onKeyDown={(e) => e.key === "Escape" && setRascunho(null)}
        aria-label="Seu nome"
        maxLength={40}
      />
    </form>
  );
}

function Ajustes({
  saude, pref, aoTrocar, aoFalar,
}: {
  saude: api.Saude | null;
  pref: Preferencias;
  aoTrocar: (p: Preferencias) => void;
  aoFalar: (texto: string) => void;
}) {
  const vozes = saude?.fala_vozes ?? [];
  const escolhida = pref.voz || saude?.fala_padrao || vozes[0]?.nome || "";
  const lenta = vozes.some((v) => v.nome === escolhida && !v.rapida);

  return (
    <section className="ajustes" aria-label="Ajustes de voz">
      <h2>Voz</h2>
      {vozes.length === 0 ? (
        <p>
          Nenhuma voz instalada. Na pasta do projeto, rode:
          <code>python -m piper.download_voices pt_BR-faber-medium --download-dir vozes</code>
        </p>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              checked={pref.auto}
              onChange={(e) => aoTrocar({ ...pref, auto: e.target.checked })}
            />
            <span>Falar as respostas sozinha</span>
          </label>
          <select
            value={escolhida}
            aria-label="Voz"
            onChange={(e) => aoTrocar({ ...pref, voz: e.target.value })}
          >
            {vozes.map((v) => (
              <option key={v.nome} value={v.nome}>
                {v.genero === "f" ? "Feminina" : "Masculina"}
              </option>
            ))}
          </select>
          <label className="ritmo">
            <span>Ritmo</span>
            <input
              type="range" min={0.7} max={1.6} step={0.05}
              value={pref.ritmo}
              onChange={(e) => aoTrocar({ ...pref, ritmo: Number(e.target.value) })}
            />
            <b>{pref.ritmo.toFixed(2).replace(".", ",")}×</b>
          </label>
          {lenta && <p>Esta voz leva uns segundos para começar a falar.</p>}
          <button className="testar" onClick={() => aoFalar(amostra(escolhida))}>Ouvir uma amostra</button>
        </>
      )}
    </section>
  );
}
