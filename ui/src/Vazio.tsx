/**
 * O ciclo do buraco negro: aproxima, afunda, e volta ao início.
 *
 * O motor (vazio.ts) só sabe desenhar um instante, dado `queda` de 0 a 1.
 * Quem conta o tempo é este arquivo.
 *
 * O CICLO
 *
 *   0 ─ 8 s    aproximação: a câmera cai de 24 para 2,4 raios
 *   8 ─ 14 s   o fundo: 6 segundos com o céu lenteado em volta da sombra
 *   14 ─ 22 s  a volta
 *
 * POR QUE A VOLTA NÃO DÁ SOLAVANCO
 *
 * A emenda de um laço se vê na DERIVADA, não no valor. Uma rampa linear
 * chega a 0 andando e sai de 0 andando no sentido contrário: o valor casa,
 * a velocidade inverte de um quadro para o outro, e o olho lê como um
 * tranco.
 *
 * `meioCosseno` vale 0 e 1 nas pontas com velocidade ZERO nas duas. Então
 * a descida termina parada, o fundo é parado, a subida começa parada e
 * termina parada — e o próximo ciclo recomeça parado. Não existe instante
 * em que a velocidade pule.
 *
 * O relógio do shader (`tempo`) nunca reinicia: o azimute e a textura do
 * disco seguem correndo. Se ele reiniciasse junto, o disco saltaria para
 * trás a cada 26 segundos.
 */

import { useEffect, useRef } from "react";
import { criarMotor } from "./vazio-gl";

const DESCE = 8;
const FUNDO = 6;
const SOBE = 8;
const CICLO = DESCE + FUNDO + SOBE;

/** 0→1 com velocidade zero nas duas pontas. */
const meioCosseno = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

function quedaEm(t: number): number {
  const s = t % CICLO;
  if (s < DESCE) return meioCosseno(s / DESCE);
  if (s < DESCE + FUNDO) return 1;
  return meioCosseno(1 - (s - DESCE - FUNDO) / SOBE);
}

export function Vazio() {
  const tela = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = tela.current;
    if (!canvas) return;

    const parado = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leve =
      matchMedia("(pointer: coarse)").matches ||
      Math.min(window.innerWidth, window.innerHeight) < 560 ||
      (navigator.hardwareConcurrency || 8) <= 4;

    let perdido = false;
    const motor = criarMotor(canvas, {
      leve,
      aoPerder: () => {
        perdido = true;
        // Sem GPU o painel fica no gradiente do CSS. É feio falhar calado,
        // mas pior seria uma tela preta no lugar do desenho.
        canvas.style.opacity = "0";
      },
    });

    if (!motor) {
      canvas.style.opacity = "0";
      return;
    }

    const ro = new ResizeObserver(() => motor.redimensionar());
    ro.observe(canvas);

    /*
     * Com reduced-motion: um quadro só, e nada se mexe. 0,16 é longe o
     * bastante para o disco inteiro caber e perto o bastante para a lente
     * já levantar a metade de trás — é a pose que explica o objeto.
     */
    if (parado) {
      motor.desenhar(30, 0.16);
      return () => {
        ro.disconnect();
        motor.destruir();
      };
    }

    let raf = 0;
    const origem = performance.now();

    const quadro = (agora: number) => {
      if (perdido) return;
      const seg = (agora - origem) / 1000;
      /*
       * DOIS relógios, de propósito.
       *
       * O do shader anda 8 s adiantado só para o céu não abrir com todas
       * as estrelas no mesmo ponto do piscar. A QUEDA usa o relógio cru:
       * adiantada junto, a página abria com 8 s de ciclo já corridos — ou
       * seja, direto no fundo do mergulho, e ninguém via a aproximação,
       * que é o começo da história.
       */
      motor.desenhar(seg + 8, quedaEm(seg));
      raf = requestAnimationFrame(quadro);
    };
    raf = requestAnimationFrame(quadro);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      motor.destruir();
    };
  }, []);

  return <canvas ref={tela} className="vazio" aria-hidden="true" />;
}
