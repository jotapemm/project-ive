/**
 * Conversa por voz, na MESMA sessão do texto.
 *
 * O que a pessoa fala entra pelo mesmo caminho da caixa: com memória da
 * conversa, com plano e com aprovação. Por isso os cartões aparecem aqui
 * também.
 *
 * Aprovar é no clique, e nunca falando: a transcrição erra, e um "sim"
 * ouvido no meio de outra frase mexeria na planilha de alguém.
 *
 * Push-to-talk: o microfone abre só enquanto a tela (ou a barra de espaço)
 * está pressionada. Segurar em qualquer lugar grava, menos nos cartões.
 */

import { useEffect, type ReactNode } from "react";
import { expressaoDe, tempo, type Momento } from "./expressao";
import { Frase } from "./Frase";
import { useGravacao } from "./microfone";
import { estadoPorExtenso, useCronometro } from "./Presenca";
import { Rosto } from "./Rosto";
import { Traco } from "./Traco";
import "./voz.css";

const FECHAR = "M6 6l12 12M18 6 6 18";

/** Onde a barra de espaço é da pessoa, e não do microfone. */
const ocupado = (alvo: EventTarget | null) =>
  alvo instanceof Element && !!alvo.closest("button, textarea, input, select, a");

export function ModoVoz({
  momento, local, fazendo, conta, dito, resposta, erro, cartao, aoDizer, aoCalar, aoParar, aoSair,
}: {
  momento: Omit<Momento, "ouvindo">;
  local: boolean;
  /** O que ela está fazendo, e a conta, se houver. Ver Presenca.tsx. */
  fazendo: string | null;
  conta: string | null;
  /** A última fala da pessoa, e o que a IVE respondeu a ela. */
  dito?: string;
  resposta?: string;
  erro?: string;
  /** O plano ou a pergunta que espera resposta. */
  cartao: ReactNode;
  aoDizer: (texto: string) => void;
  aoCalar: () => void;
  aoParar: () => void;
  aoSair: () => void;
}) {
  const { estado, erro: erroMic, nivel, comecar, parar, suportado } = useGravacao(aoDizer);
  const livre = !momento.rodando && estado !== "ouvindo";

  function abrir() {
    if (!livre) return;
    aoCalar(); // senão o microfone grava a própria IVE
    comecar();
  }

  useEffect(() => {
    const desce = (e: KeyboardEvent) => {
      if (e.key === "Escape") return aoSair();
      if (e.code !== "Space" || ocupado(e.target)) return;
      e.preventDefault(); // segurada, ela rolaria a tela
      if (!e.repeat) abrir();
    };
    const sobe = (e: KeyboardEvent) => {
      if (e.code === "Space") parar();
    };
    window.addEventListener("keydown", desce);
    window.addEventListener("keyup", sobe);
    // Trocou de programa com a tecla apertada: o "soltou" nunca chegaria.
    window.addEventListener("blur", parar);
    return () => {
      window.removeEventListener("keydown", desce);
      window.removeEventListener("keyup", sobe);
      window.removeEventListener("blur", parar);
    };
  });

  const ouvindo = estado === "gravando";
  const expressao = expressaoDe({
    ...momento, ouvindo, rodando: momento.rodando || estado === "ouvindo",
  });
  const trabalhando = momento.rodando && !momento.pergunta;
  const segundos = useCronometro(trabalhando);

  const frase = estado === "ouvindo" ? "Entendendo"
    : estadoPorExtenso(expressao, { segundos, local, fazendo, pendencias: momento.pendencias }) || (dito ? "" : suportado ? "Pode falar" : "Sem microfone");
  const problema = erroMic ?? erro;

  return (
    <div
      className={`modo-voz ${cartao ? "com-cartao" : ""}`}
      onPointerDown={(e) => {
        if (e.button === 0 && !ocupado(e.target) && !(e.target as Element).closest(".cartao")) abrir();
      }}
      onPointerUp={parar}
      onPointerLeave={parar}
    >
      <button className="sair-voz" onClick={aoSair} title="Voltar para o texto (Esc)" aria-label="Voltar para o texto">
        <Traco d={FECHAR} />
      </button>

      <div className="palco-voz">
        <Rosto expressao={expressao} tamanho={cartao ? 96 : 240} volume={nivel} />

        {frase && <h1 role="status"><Frase>{frase}</Frase></h1>}
        {conta && <span className="conta">{conta}</span>}
        {trabalhando && segundos >= 3 && <time aria-hidden>{tempo(segundos)}</time>}

        {dito && !ouvindo && <p className="dito">“{dito}”</p>}
        {resposta && !ouvindo && !cartao && <p className="resposta-voz">{resposta}</p>}
        {problema && !ouvindo && <p className="situacao problema" role="alert">{problema}</p>}
        {cartao}
      </div>

      <div className="pe-voz">
        {momento.rodando && !cartao ? (
          <button className="parar-voz" onClick={aoParar}><i className="quadrado" />Parar</button>
        ) : (
          <p>
            {cartao ? "Aqui é no clique: falar “sim” não aprova nada."
              : suportado ? "Segure a barra de espaço, ou o mouse em qualquer lugar, e fale."
              : "Este computador não liberou o microfone. No Windows: Configurações, Privacidade, Microfone."}
          </p>
        )}
      </div>
    </div>
  );
}
