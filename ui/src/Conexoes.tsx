/**
 * As conexões: o que a iVE alcança neste computador, e o que fazer com o que
 * falta. Quem confere é o Python (ive/conexoes.py). O microfone é daqui, porque
 * é a tela que pede a permissão.
 */

import { useEffect, useState } from "react";
import * as api from "./api";
import { Traco } from "./Traco";

const TOMADA = "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4";
const SINAL = { ligada: "certo", problema: "atencao", desligada: "neutro" } as const;

async function microfone(): Promise<api.Conexao> {
  const c = { id: "microfone", nome: "Microfone", importa: false };
  try {
    const { state } = await navigator.permissions.query({ name: "microphone" as PermissionName });
    if (state === "denied")
      return { ...c, estado: "problema", frase: "Bloqueado. No Windows: Configurações, Privacidade, Microfone." };
    const aparelhos = await navigator.mediaDevices.enumerateDevices();
    return aparelhos.some((a) => a.kind === "audioinput")
      ? { ...c, estado: "ligada", frase: "Pronto." }
      : { ...c, estado: "desligada", frase: "Nenhum microfone ligado a este computador." };
  } catch {
    return { ...c, estado: "problema", frase: "Não consegui conferir." };
  }
}

export function Conexoes({ aberta, aoAbrir }: { aberta: boolean; aoAbrir: () => void }) {
  const [lista, setLista] = useState<api.Conexao[]>([]);
  const [conferindo, setConferindo] = useState(false);
  const [falhou, setFalhou] = useState(false);

  async function conferir() {
    setConferindo(true);
    try {
      const [doPc, mic] = await Promise.all([api.conexoes(), microfone()]);
      setLista([...doPc.filter((c) => c.id !== "voicestudio"), mic, ...doPc.filter((c) => c.id === "voicestudio")]);
      setFalhou(false);
    } catch {
      setFalhou(true);
    }
    setConferindo(false);
  }
  // Ao abrir o programa, e de novo cada vez que a pessoa vem olhar.
  useEffect(() => {
    if (aberta || lista.length === 0) conferir();
  }, [aberta]);

  const faltam = lista.filter((c) => c.importa && c.estado !== "ligada").length;
  return (
    <>
      {aberta && (
        <section className="ajustes conexoes" aria-label="Conexões" aria-busy={conferindo}>
          <h2>Conexões</h2>
          <ul>
            {lista.map((c) => (
              <li key={c.id}>
                <span className={`sinal ${SINAL[c.estado]}`}>{c.nome}<em>, {c.estado}</em></span>
                <p>{c.frase}</p>
              </li>
            ))}
          </ul>
          {falhou && <p role="alert">Não consegui conferir agora.</p>}
          <button className="testar" onClick={conferir} disabled={conferindo}>
            {conferindo ? "Conferindo…" : "Conferir de novo"}
          </button>
        </section>
      )}
      <button className={`linha ${aberta ? "aberta" : ""}`} onClick={aoAbrir} aria-expanded={aberta}
        title={faltam ? `Conexões: ${faltam} para você olhar` : "Conexões"}>
        <Traco d={TOMADA} />
        <span>Conexões</span>
        {faltam > 0 && <i className="faltam" aria-label={`${faltam} para você olhar`}>{faltam}</i>}
      </button>
    </>
  );
}
