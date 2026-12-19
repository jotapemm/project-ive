/**
 * A barra da esquerda: a marca, o que começa uma conversa, as rotinas da
 * empresa, as conversas e, embaixo, os ajustes e quem está usando.
 *
 * Recolhida, ela vira uma coluna de ícones. Numa janela estreita já nasce
 * assim.
 */

import { useEffect, useRef, useState } from "react";
import type * as api from "./api";
import { ListaDeConversas } from "./ListaDeConversas";
import { AjustesDaIlha } from "./AjustesDaIlha";
import { casca } from "./casca";
import { Conexoes } from "./Conexoes";
import { amostra } from "./frases";
import { Marca } from "./Marca";
import { Traco } from "./Traco";
import type { Preferencias } from "./voz";
import "./barra.css";

const LINHAS = "M4 7h16M4 12h16M4 17h16";
const CODIGO = "M8 8l-4 4 4 4M16 8l4 4-4 4";
const CONTROLES = "M4 8h9M19 8h1M4 16h1M11 16h9M16 5v6M8 13v6";

export function Barra({
  saude, nome, rotinas, conversas, atual, vendo, tecnico, vozPref, falando,
  aoTrocarNome, aoLimpar, aoVerConversa, aoPedir, aoTrocarTecnico, aoTrocarVoz, aoFalar, aoAbrirAjustes,
}: {
  saude: api.Saude | null;
  nome: string;
  rotinas: api.Rotina[];
  conversas: api.ConversaNaLista[];
  /** A conversa de agora, e a que está na tela (pode ser uma antiga). */
  atual: string | null;
  vendo: string | null;
  /** Modo avançado ligado. */
  tecnico: boolean;
  vozPref: Preferencias;
  falando: boolean;
  aoTrocarNome: (n: string) => void;
  aoLimpar: () => void;
  aoVerConversa: (sessao: string) => void;
  /** Escreve o pedido na caixa, sem enviar. */
  aoPedir: (pedido: string) => void;
  aoTrocarTecnico: (sim: boolean) => void;
  aoTrocarVoz: (p: Preferencias) => void;
  aoFalar: (texto: string) => void;
  /** As vozes mudam com o programa aberto: o VoiceStudio abre e fecha. */
  aoAbrirAjustes: () => void;
}) {
  const [recolhida, setRecolhida] = useState(() => matchMedia("(max-width: 760px)").matches);
  // Um painel de cada vez: os dois juntos não caberiam.
  const [painel, setPainel] = useState<"ajustes" | "conexoes" | null>(null);
  const ajustando = painel === "ajustes";
  const abrir = (qual: "ajustes" | "conexoes") => () => {
    if (qual === "ajustes") aoAbrirAjustes();
    setPainel(recolhida || painel !== qual ? qual : null);
    setRecolhida(false);
  };

  return (
    <aside className={`barra ${recolhida ? "recolhida" : ""}`}>
      <header>
        <Marca altura={24} />
        {saude?.demonstracao && <span className="demonstracao">demonstração</span>}
        <button
          className="botao-barra"
          onClick={() => {
            setRecolhida(!recolhida);
            setPainel(null);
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

      <ListaDeConversas
        rotinas={rotinas} conversas={conversas} atual={atual} vendo={vendo}
        aoEscolher={aoVerConversa} aoPedir={aoPedir}
      />

      <footer>
        <Conexoes aberta={painel === "conexoes" && !recolhida} aoAbrir={abrir("conexoes")} />
        {ajustando && !recolhida && (
          <div className="paineis">
            {casca && <AjustesDaIlha casca={casca} />}
            <Ajustes saude={saude} pref={vozPref} falando={falando} aoTrocar={aoTrocarVoz} aoFalar={aoFalar} />
          </div>
        )}
        <button
          className="linha" role="switch" aria-checked={tecnico}
          onClick={() => aoTrocarTecnico(!tecnico)}
          title="Mostra o terminal, o mapa de execução e os detalhes técnicos"
        >
          <Traco d={CODIGO} />
          <span>Modo avançado</span>
          <i className="chave" aria-hidden />
        </button>
        <button
          className={`linha ${ajustando ? "aberta" : ""}`}
          onClick={abrir("ajustes")}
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
  saude, pref, falando, aoTrocar, aoFalar,
}: {
  saude: api.Saude | null;
  pref: Preferencias;
  falando: boolean;
  aoTrocar: (p: Preferencias) => void;
  aoFalar: (texto: string) => void;
}) {
  const vozes = saude?.fala_vozes ?? [];
  const escolhida = pref.voz || saude?.fala_padrao || vozes[0]?.nome || "";
  const atual = vozes.find((v) => v.nome === escolhida);
  // Quanto esta voz demora para começar, medido na amostra: cada computador é um.
  const pedida = useRef(0);
  const [demora, setDemora] = useState<number | null>(null);
  useEffect(() => setDemora(null), [escolhida]);
  useEffect(() => {
    if (!falando || !pedida.current) return;
    setDemora((performance.now() - pedida.current) / 1000);
    pedida.current = 0;
  }, [falando]);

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
                {v.rotulo ?? (v.genero === "f" ? "Feminina" : "Masculina")}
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
          {demora !== null
            ? <p>Levou {demora.toFixed(1).replace(".", ",")} s para começar a falar.</p>
            : atual && !atual.rapida && <p>Esta voz leva uns segundos para começar a falar.</p>}
          {atual?.motor === "voicestudio" && (
            <p className="situacao">Confira no VoiceStudio a licença desta voz. A que vem nele não pode ser usada para vender nem com clientes.</p>
          )}
          <button className="testar" onClick={() => {
            setDemora(null);
            pedida.current = performance.now();
            aoFalar(amostra(escolhida));
          }}>Ouvir uma amostra</button>
        </>
      )}
    </section>
  );
}
