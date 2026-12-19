/**
 * O rosto da IVE na tela. A conta está no cara.ts; aqui só se desenha.
 *
 * O laço escreve os atributos direto no SVG, fora do React: 60 desenhos por
 * segundo não podem virar 60 renders da tela em volta.
 *
 * O processador é do modelo local. Por isso o laço roda a 30 quadros, dorme
 * entre um movimento e outro, e cochilando para de vez. Com a janela
 * escondida, o navegador já não chama o requestAnimationFrame.
 *
 * A exceção é quando ela segue o mouse: a 30 o olhar anda aos trancos, e aí
 * vale todo quadro que a tela der.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import {
  aoOlhar, assentou, DE_OLHO_FECHADO, EXPRESSOES, formas, noLimite, olhar, olharPara, pose, seguindo, soltarOlhar, vida,
  type Atributos, type Expressao, type Pose,
} from "./cara";

const menosMovimento = matchMedia("(prefers-reduced-motion: reduce)");
const NASCER = 1.25; // s
const ESPIAR = 80; // ms entre uma olhada e outra, com ela quieta

/* Nomes do SVG: o React traduz strokeWidth sozinho, setAttribute não. */
const pintar = (n: Element, a: Atributos) => {
  for (const k in a) {
    const nome = k === "strokeWidth" ? "stroke-width" : k, valor = String(a[k]);
    // Escrever o mesmo valor também faria o navegador redesenhar.
    if (n.getAttribute(nome) !== valor) n.setAttribute(nome, valor);
  }
};

export function Rosto({
  expressao,
  tamanho,
  volume = 0,
  nasce = false,
  className = "",
}: {
  expressao: Expressao;
  /** Em px. */
  tamanho: number;
  /** A voz da pessoa, de 0 a 1: ouvindo, o olho abre junto. */
  volume?: number;
  /** Começa como o pingo do "ive" e vira o rosto. */
  nasce?: boolean;
  className?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const som = useRef(volume);
  som.current = volume;
  // O que continua de uma expressão para a outra: a pose, a velocidade, o piscar.
  const corpo = useRef<{ v: Pose; vel: Partial<Pose>; nasceu: number | null; semente: number }>(null);
  corpo.current ??= { v: pose(expressao), vel: {}, nasceu: null, semente: Math.random() * 10 };

  function desenhar(abre = 1, nascendo: number | null = null) {
    const g = svg.current!.firstElementChild!;
    const f = formas(corpo.current!.v, abre, nascendo);
    const [cara, ...pecas] = Array.from(g.children);
    pintar(g, f.tudo);
    pintar(cara, f.corpo);
    f.lados.forEach((l, i) => {
      pintar(pecas[i * 3], l.cilio);
      pintar(pecas[i * 3 + 1], l.olho);
      pintar(pecas[i * 3 + 2], l.bochecha);
    });
  }

  // Antes da primeira pintura, para o rosto nunca aparecer vazio.
  useLayoutEffect(() => {
    if (menosMovimento.matches) corpo.current!.v = pose(expressao);
    desenhar(1, nasce && !menosMovimento.matches && corpo.current!.nasceu === null ? 0 : null);
  }, [expressao]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (menosMovimento.matches) return;
    const c = corpo.current!;
    const desde = performance.now() / 1000;
    const alvo = pose(expressao);
    // Só a voz da pessoa pede resposta mais fina que 30 por segundo.
    const passoMinimo = expressao === "ouvindo" ? 0 : 0.03;
    const pisca = !DE_OLHO_FECHADO.includes(expressao);
    let piscou = pisca ? desde : -9; // piscar esconde a troca de cara
    let proxima = desde + 2.4 + Math.random() * 3.4;
    let antes = desde, quadro = 0, espera = 0;
    // O nascimento é um só, mesmo que a expressão mude no meio dele.
    if (nasce) c.nasceu ??= desde;

    const passo = () => {
      const t = performance.now() / 1000;
      const nascendo = c.nasceu !== null && t - c.nasceu < NASCER;
      if (!nascendo && !seguindo() && t - antes < passoMinimo) {
        quadro = requestAnimationFrame(passo);
        return;
      }
      const dt = Math.min(0.034, t - antes);
      antes = t;

      const jeito = vida(expressao, t - desde, t, c.semente, som.current);
      const r = svg.current!.getBoundingClientRect();
      const para = olhar(r.left + r.width / 2, r.top + r.height / 2);
      const atencao = expressao === "pronta" ? 1 : 0.45;
      // Com o mouse por perto ela olha para ele, e não em volta.
      const distraida = expressao === "pronta" && (para.yaw || para.pitch) ? 0 : 1;
      const meta = noLimite({
        ...alvo,
        yaw: alvo.yaw + jeito.yaw * distraida + para.yaw * atencao,
        pitch: alvo.pitch + jeito.pitch * distraida + para.pitch * atencao,
        roll: alvo.roll + jeito.roll,
        y: alvo.y + jeito.y,
        bDy: alvo.bDy + jeito.bDy,
        eh: alvo.eh * jeito.h,
        dh: alvo.dh * jeito.h,
      });

      // Mola: o olhar é um salto, o resto assenta. Dois meios passos por
      // quadro, para ela não tremer quando o computador está ocupado.
      for (let i = 0; i < 2; i++)
        for (const k of Object.keys(meta) as (keyof Pose)[]) {
          const salto = k === "yaw" || k === "pitch";
          const vel = (c.vel[k] ?? 0) +
            ((meta[k] - c.v[k]) * (salto ? 320 : 210) - (c.vel[k] ?? 0) * (salto ? 33 : 23)) * (dt / 2);
          c.vel[k] = vel;
          c.v[k] += vel * (dt / 2);
        }

      if (pisca && t > proxima) {
        piscou = t;
        proxima = t + 2.4 + Math.random() * 3.4;
      }
      const p = t - piscou;
      const abre = p < 0.07 ? 1 - p / 0.07 : p < 0.2 ? (p - 0.07) / 0.13 : 1;
      desenhar(nascendo ? 1 : abre, nascendo ? (t - c.nasceu!) / NASCER : null);

      if (nascendo || p < 0.2 || !assentou(c.v, c.vel, meta)) {
        quadro = requestAnimationFrame(passo);
        return;
      }
      if (expressao === "cochilando") return;
      espera = window.setTimeout(continuar, ESPIAR);
    };
    const continuar = () => {
      espera = 0;
      antes = performance.now() / 1000 - 0.016; // o sono não conta como tempo da mola
      quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    const largar = aoOlhar(() => {
      if (!espera) return; // já está acordada
      clearTimeout(espera);
      continuar();
    });
    return () => {
      largar();
      cancelAnimationFrame(quadro);
      clearTimeout(espera);
    };
  }, [expressao, nasce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (menosMovimento.matches) return;
    const mexeu = (e: PointerEvent) => olharPara(e.clientX, e.clientY);
    const casa = document.documentElement;
    window.addEventListener("pointermove", mexeu);
    casa.addEventListener("pointerleave", soltarOlhar);
    return () => {
      window.removeEventListener("pointermove", mexeu);
      casa.removeEventListener("pointerleave", soltarOlhar);
    };
  }, []);

  return (
    <svg
      ref={svg}
      className={`rosto ${className}`}
      viewBox="-100 -100 200 200"
      width={tamanho}
      height={tamanho}
      role="img"
      aria-label={`iVE, ${EXPRESSOES[expressao].nome}`}
    >
      <g>
        <rect />
        <rect /><path strokeLinejoin="round" /><rect />
        <rect /><path strokeLinejoin="round" /><rect />
      </g>
    </svg>
  );
}
