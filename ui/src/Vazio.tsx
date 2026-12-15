/**
 * O buraco negro: câmera parada, matéria girando.
 *
 * Não há aproximação. A câmera fica fixa em 4,3 raios — a distância onde o
 * disco ainda envolve a vista (a borda interna dele é 2,2; mais perto, ele
 * escapa do quadro). O que se move é a matéria em órbita e o arrasto lento
 * do ângulo da câmera.
 *
 * Por isso `queda` é a constante 1: o motor continua aceitando o parâmetro
 * e desenhando o fundo do mergulho, só que para sempre.
 *
 * O relógio do shader entra 8 s adiantado só para o céu não abrir com
 * todas as estrelas no mesmo ponto do piscar.
 */

import { useEffect, useRef } from "react";
import { criarMotor } from "./vazio-gl";

export function Vazio({ className }: { className?: string }) {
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
        // sem GPU sobra o gradiente do CSS; melhor que um retângulo preto
        canvas.style.opacity = "0";
      },
    });
    if (!motor) {
      canvas.style.opacity = "0";
      return;
    }

    const ro = new ResizeObserver(() => motor.redimensionar());
    ro.observe(canvas);

    const desenhar = (seg: number) => motor.desenhar(seg + 8, 1);
    // primeiro quadro síncrono: em aba de segundo plano o rAF não dispara
    desenhar(0);

    const limpar = () => {
      ro.disconnect();
      motor.destruir();
    };

    if (parado) return limpar;

    let raf = 0;
    const origem = performance.now();
    const quadro = (agora: number) => {
      if (perdido) return;
      desenhar((agora - origem) / 1000);
      raf = requestAnimationFrame(quadro);
    };
    raf = requestAnimationFrame(quadro);

    return () => {
      cancelAnimationFrame(raf);
      limpar();
    };
  }, []);

  return <canvas ref={tela} className={className ?? "vazio"} aria-hidden="true" />;
}
