/**
 * A ilha que estica e encolhe.
 *
 * A pílula tem sempre o tamanho do que está escrito nela (o `miolo`). Quando
 * isso muda, ela vai do tamanho velho ao novo, o rosto desliza para o lugar
 * dele, o conteúdo novo entra e uma cópia do velho some por baixo: sem a
 * cópia, fechar seria um corte seco.
 *
 * Quem sabe onde ela cai na tela é a casca: perto da borda de baixo ela cresce
 * para cima, e perto da direita, para a esquerda.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import type { Casca } from "./casca";

const ABRIR = { duration: 380, easing: "cubic-bezier(.2, 1.12, .3, 1)" }; // sai rápido e pousa
const FECHAR = { duration: 260, easing: "cubic-bezier(.3, 0, .1, 1)" };
const SUMIR = { duration: 130, easing: "ease-out" };

const PINGO = 12;

type Caixa = { x: number; y: number; w: number; h: number };
const menosMovimento = matchMedia("(prefers-reduced-motion: reduce)");
const emCss = ({ x, y, w, h }: Caixa) =>
  ({ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

/** `cena` = o nome do que está escrito agora. `avista` falso esconde a ilha. */
export function useElastico(casca: Casca, cena: string, avista: boolean) {
  const pilula = useRef<HTMLDivElement>(null);
  const miolo = useRef<HTMLDivElement>(null);
  const conteudo = useRef<HTMLDivElement>(null);
  const sombra = useRef<HTMLDivElement>(null);

  const alvo = useRef<Caixa | null>(null); // para onde ela vai, ou onde está
  const andando = useRef<Animation | null>(null);
  const serie = useRef(0); // sobe a cada mudança: resposta atrasada não vale
  // Como estava antes da última mudança, para ter de onde sair.
  const antes = useRef<{ cena: string; copia: Node | null; rosto: DOMRect | null; folha: DOMRect | null }>(
    { cena, copia: null, rosto: null, folha: null });

  function parar(onde: Caixa) {
    andando.current?.cancel();
    andando.current = null;
    alvo.current = onde;
    Object.assign(pilula.current!.style, emCss(onde), { visibility: "visible" });
  }

  async function ajustar() {
    const el = pilula.current, m = miolo.current?.getBoundingClientRect();
    if (!el || !m) return;
    const w = avista ? Math.ceil(m.width) + 2 : 0, h = avista ? Math.ceil(m.height) + 2 : 0; // + a borda
    if (w && alvo.current?.w === w && alvo.current.h === h) return;
    const minha = ++serie.current;
    const onde = await casca.ilha.tamanho(w, h);
    if (minha !== serie.current) return;
    if (!w || !onde) {
      alvo.current = null;
      return;
    }
    const nova = { ...onde, w, h };
    const velha = alvo.current && el.getBoundingClientRect(); // no meio do caminho também vale
    parar(nova);
    if (menosMovimento.matches) return casca.ilha.assentar();
    // Na primeira vez ela nasce de um pingo, no próprio centro. Crescendo, e não
    // com scale: um scale na pílula estragaria a medida do que está dentro.
    const de = velha
      ? { x: velha.x, y: velha.y, w: velha.width, h: velha.height }
      : { x: nova.x + w / 2 - PINGO / 2, y: nova.y + h / 2 - PINGO / 2, w: PINGO, h: PINGO };
    andando.current = el.animate([emCss(de), emCss(nova)], w * h >= de.w * de.h ? ABRIR : FECHAR);
    andando.current.onfinish = () => {
      andando.current = null;
      casca.ilha.assentar();
    };
  }

  const ajuste = useRef(ajustar);
  ajuste.current = ajustar;

  // Trocou o que está escrito: o velho some, o rosto desliza, a pílula estica.
  useLayoutEffect(() => {
    const { copia, rosto, folha } = antes.current;
    ajuste.current();
    if (antes.current.cena === cena || menosMovimento.matches) return;
    antes.current.cena = cena;

    const casa = miolo.current!.getBoundingClientRect();
    if (copia && folha && sombra.current) {
      const velho = copia as HTMLElement;
      Object.assign(velho.style, {
        position: "absolute", left: `${folha.x}px`, top: `${folha.y}px`, width: `${folha.width}px`,
      });
      sombra.current.replaceChildren(velho);
      velho.animate([{ opacity: 1 }, { opacity: 0 }], SUMIR).onfinish = () => velho.remove();
    }
    const cara = miolo.current!.querySelector(".rosto");
    if (cara && rosto) {
      const r = cara.getBoundingClientRect();
      const dx = rosto.x - (r.x - casa.x), dy = rosto.y - (r.y - casa.y), k = rosto.width / r.width;
      if (dx || dy || k !== 1)
        cara.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: "none" }], ABRIR);
    }
  }, [cena, avista]);

  // Guarda como ficou, para a próxima mudança. Relativo ao miolo: a pílula
  // anda, e ele anda junto.
  useLayoutEffect(() => {
    const casa = miolo.current?.getBoundingClientRect(), c = conteudo.current;
    if (!casa || !c) return;
    const dentro = (r: DOMRect) => new DOMRect(r.x - casa.x, r.y - casa.y, r.width, r.height);
    const cara = miolo.current!.querySelector(".rosto");
    antes.current = {
      cena,
      copia: c.cloneNode(true),
      folha: dentro(c.getBoundingClientRect()),
      // No meio do deslizar, vale o tamanho de destino: é o que o CSS diz.
      rosto: cara && !cara.getAnimations().length ? dentro(cara.getBoundingClientRect()) : antes.current.rosto,
    };
  });

  useEffect(() => {
    // O texto muda sem trocar de cena: o tempo correndo, o passo seguinte.
    const ro = new ResizeObserver(() => ajuste.current());
    ro.observe(miolo.current!);
    // A casca mudou ela de lugar: arrastada, ou o monitor mudou.
    const largar = casca.ao("lugar", (onde) => {
      const a = alvo.current ?? tamanhoDe(miolo.current!);
      parar({ ...a, ...onde });
    });
    return () => {
      ro.disconnect();
      largar();
    };
  }, [casca]);

  return { pilula, miolo, conteudo, sombra };
}

function tamanhoDe(el: HTMLElement): Caixa {
  const { width, height } = el.getBoundingClientRect();
  return { x: 0, y: 0, w: Math.ceil(width) + 2, h: Math.ceil(height) + 2 };
}
