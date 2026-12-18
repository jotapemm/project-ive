/** Pedaços que a janela e a ilha usam igual. */

import { useEffect, useRef, useState } from "react";
import * as voz from "./voz";

/**
 * Um valor guardado no navegador, que muda sozinho quando a outra tela mexe
 * nele: a ilha e a janela dividem o mesmo `localStorage`.
 */
export function useGuardado<T>(
  chave: string, carregar: () => T, guardar: (v: T) => T | void,
): [T, (v: T) => void] {
  const [valor, setValor] = useState(carregar);
  const ler = useRef(carregar);
  ler.current = carregar;
  useEffect(() => {
    const mexeram = (e: StorageEvent) => e.key === chave && setValor(ler.current());
    window.addEventListener("storage", mexeram);
    return () => window.removeEventListener("storage", mexeram);
  }, [chave]);
  return [valor, (novo) => setValor(guardar(novo) ?? novo)];
}

/** Sem ninguém mexer por este tempo, ela cochila. */
const COCHILO = 10 * 60_000;

/** `acordada` = tem coisa acontecendo, mesmo sem mouse nem teclado aqui. */
export function useDormindo(acordada: boolean): boolean {
  const [dormindo, setDormindo] = useState(false);
  useEffect(() => {
    let id = 0;
    const acordar = () => {
      clearTimeout(id);
      setDormindo(false);
      id = window.setTimeout(() => setDormindo(true), COCHILO);
    };
    const sinais = ["pointermove", "pointerdown", "keydown"] as const;
    sinais.forEach((e) => window.addEventListener(e, acordar));
    acordar();
    return () => {
      clearTimeout(id);
      sinais.forEach((e) => window.removeEventListener(e, acordar));
    };
  }, [acordada]);
  return dormindo && !acordada;
}

/** A voz dela, e se está falando agora. */
export function useFala(pref: voz.Preferencias) {
  const [falando, setFalando] = useState(false);
  const atual = useRef(pref);
  atual.current = pref;
  // Sobe a cada fala: a que foi interrompida não apaga o "falando" da nova.
  const vez = useRef(0);

  async function falar(texto: string) {
    const minha = ++vez.current;
    await voz.falar(texto, atual.current, () => vez.current === minha && setFalando(true));
    if (vez.current === minha) setFalando(false);
  }
  function calar() {
    vez.current += 1;
    voz.calar();
    setFalando(false);
  }
  // Não deixa fala órfã tocando se a tela sair.
  useEffect(() => () => voz.calar(), []);
  return { falando, falar, calar };
}
