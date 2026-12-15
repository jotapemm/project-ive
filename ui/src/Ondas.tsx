/**
 * O fundo de caracteres em ondas. Aqui só mora o liga e desliga; o desenho
 * está no mar.ts.
 *
 * Com a conversa aberta não fica nada rodando: terminado o sumiço, o laço e
 * os observadores vão embora junto.
 */

import { useEffect, useRef } from "react";
import { ligar } from "./mar";
import "./ondas.css";

/* ms. É o mesmo .6s da transição no ondas.css: mudou um, mude o outro. */
const SUMICO = 600;

export function Ondas({ ativa }: { ativa: boolean }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const desligar = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (ativa) {
      // Voltou antes de sumir de vez: o mar ainda está ligado, e ligar de
      // novo deixaria dois laços no mesmo canvas.
      desligar.current ??= ligar(tela.current!);
      return;
    }
    const fim = setTimeout(() => {
      desligar.current?.();
      desligar.current = null;
    }, SUMICO);
    return () => clearTimeout(fim);
  }, [ativa]);

  useEffect(
    () => () => {
      desligar.current?.();
      desligar.current = null;
    },
    [],
  );

  return (
    <canvas ref={tela} className={ativa ? "ondas" : "ondas ondas-some"} aria-hidden />
  );
}
