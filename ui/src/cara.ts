/**
 * O rosto da IVE, só a conta: expressão + olhar + tempo → formas.
 *
 * Não tem React nem tela aqui. Quem desenha é o Rosto.tsx; o que está aqui
 * dá para testar sem navegador (testes/cara.test.ts).
 *
 * O nome é cara.ts e não rosto.ts porque no Windows "./Rosto" e "./rosto" são
 * o mesmo caminho, e o import pegaria o arquivo errado.
 *
 * As medidas vêm do desenho original, com o raio do círculo valendo 100.
 *
 * A COR DIZ UMA COISA SÓ: roxa = ela está parada esperando pela pessoa.
 */

const RAD = Math.PI / 180;
const OLHO = { x: 30.6, y: -8.1, w: 28.6, h: 63.3 };
const BOCHECHA = { x: 52.6, y: 38.9, w: 15.4, h: 4.2 };

const ROXA = { cara: "#8257f5", olho: "#ffffff", cilio: "#e3dbff", boch: "#a08cff", cora: "#c9bcff" };
const BRANCA = { cara: "#f2f2f7", olho: "#8257f5", cilio: "#8257f5", boch: "#d6d4e0", cora: "#c3b2ff" };

/*
 * Uma pose. `e` = olho da esquerda, `d` = olho da direita.
 *   yaw, pitch, roll   para onde a cabeça vira (graus)
 *   claro              1 = branca, 0 = roxa
 *   cora, bDy, bW      bochecha: o quanto cora, sobe e alarga
 *   w, h, r            largura, altura e canto do olho
 *   tilt               > 0 baixa o canto de dentro (decidida), < 0 o de fora
 *   arco, dy, cil      curva do olho, quanto ele desce, giro do cílio
 */
const NEUTRA = {
  yaw: 0, pitch: 0, roll: 0, y: 0, claro: 1, cora: 0, bDy: 0, bW: 1,
  ew: 1, eh: 1, er: 8.5, etilt: 0, earco: 0, edy: 0, ecil: 0,
  dw: 1, dh: 1, dr: 8.5, dtilt: 0, darco: 0, ddy: 0, dcil: 0,
};
export type Pose = typeof NEUTRA;

type Olho = Partial<Record<"w" | "h" | "r" | "tilt" | "arco" | "dy" | "cil", number>>;
const dois = (o: Olho): Partial<Pose> =>
  Object.fromEntries(Object.entries(o).flatMap(([k, v]) => [["e" + k, v], ["d" + k, v]]));

export type Expressao =
  | "pronta" | "ouvindo" | "falando" | "pensando" | "focada" | "tuavez"
  | "seria" | "preocupada" | "feliz" | "piscadinha" | "cochilando";

export const EXPRESSOES: Record<Expressao, { nome: string; p: Partial<Pose> }> = {
  pronta: { nome: "pronta", p: {} },
  ouvindo: { nome: "ouvindo", p: { ...dois({ h: 1.1, w: 1.08, cil: 10 }), pitch: -3, roll: -6, bDy: -2 } },
  falando: { nome: "falando", p: { ...dois({ cil: 6 }), bDy: -2, cora: 0.35 } },
  pensando: { nome: "pensando", p: { yaw: 17, pitch: -15, roll: 4, eh: 0.74, edy: 3, dh: 0.96, ecil: 4, dcil: 8 } },
  focada: { nome: "trabalhando", p: { ...dois({ h: 0.72, tilt: 4.5, dy: 5 }), pitch: 8, bW: 0.9 } },
  tuavez: { nome: "esperando por você", p: { ...dois({ h: 1.08, cil: 14 }), claro: 0, roll: 6, bDy: -3, cora: 0.7 } },
  seria: { nome: "parada, esperando por você", p: { ...dois({ h: 0.5, r: 6.5, dy: 3, w: 1.06 }), bW: 0.78, claro: 0 } },
  preocupada: { nome: "com um problema", p: { ...dois({ h: 0.8, tilt: -5, dy: 2, cil: -8 }), roll: -4, pitch: 7, bDy: 2, bW: 0.9 } },
  feliz: { nome: "satisfeita", p: { ...dois({ h: 0.1, w: 1.3, r: 5.6, arco: 12, dy: 5, cil: 26 }), bDy: -7, bW: 1.15, cora: 1 } },
  piscadinha: { nome: "piscando um olho", p: { roll: 7, eh: 1.04, ecil: 10, dh: 0.1, dw: 1.25, dr: 5.4, darco: 10, ddy: 4, dcil: 24, bDy: -5, cora: 0.8, yaw: 5 } },
  cochilando: { nome: "cochilando", p: { ...dois({ h: 0.08, w: 1.2, r: 3.6, arco: -7, dy: 12, cil: -20 }), pitch: 8, roll: 7, bDy: -1 } },
};

/** Nestas o olho já está fechado: piscar não mostraria nada. */
export const DE_OLHO_FECHADO: Expressao[] = ["feliz", "cochilando", "piscadinha"];

export const pose = (e: Expressao): Pose => ({ ...NEUTRA, ...EXPRESSOES[e].p });

const prende = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const suave = (t: number) => { t = prende(t, 0, 1); return t * t * (3 - 2 * t); };
const pouso = (t: number) => 1 - (1 - prende(t, 0, 1)) ** 4;

/** Até onde ela vira sem os olhos saírem do rosto. */
export function noLimite<T extends { yaw: number; pitch: number }>(o: T): T {
  const n = Math.max(1, Math.hypot(o.yaw / 30, o.pitch / 20));
  return { ...o, yaw: o.yaw / n, pitch: o.pitch / n };
}

/* --- o jeito de cada uma --------------------------------------------- */

/**
 * O movimento próprio de cada expressão: pequenos desvios somados à pose.
 *
 * `u` = segundos nesta expressão, `t` = relógio, `s` = semente (para dois
 * rostos não andarem juntos), `volume` = a voz da pessoa, de 0 a 1.
 *
 * As que duram minutos (pronta, pensando, focada, tuavez) andam aos saltos e
 * param entre um e outro. Um balanço contínuo obrigaria a janela inteira a
 * ser redesenhada sem parar, e quem precisa do processador é o modelo.
 */
export function vida(e: Expressao, u: number, t: number, s: number, volume: number) {
  const o = { yaw: 0, pitch: 0, roll: 0, y: 0, h: 1, bDy: 0 };
  switch (e) {
    case "pronta": {
      // Olha em volta: um lugar novo a cada 2,6 s, e a cada três volta ao centro.
      const passo = Math.floor((t + s) / 2.6);
      const acaso = (k: number) => { const n = Math.sin(passo * k + s) * 43758.5453; return (n - Math.floor(n)) * 2 - 1; };
      if (passo % 3) { o.yaw = acaso(12.9898) * 17; o.pitch = acaso(78.233) * 8; }
      break;
    }
    case "ouvindo":
      o.h = 1 + volume * 0.16;
      o.bDy = -volume * 3;
      break;
    case "falando": {
      const som = Math.abs(Math.sin(t * 5.1) * Math.sin(t * 2.3 + 1));
      o.y = -som * 3;
      o.bDy = -som * 3;
      o.roll = Math.sin(t * 0.9) * 4;
      break;
    }
    case "pensando": {
      const lado = Math.floor(u / 2.8) % 2;
      o.yaw = lado ? -34 : 0;
      o.roll = lado ? -8 : 0;
      break;
    }
    case "focada": {
      // Corre da esquerda para a direita e volta, como quem lê linha por linha.
      const c = (u % 2.1) / 2.1;
      o.yaw = c < 0.84 ? -17 + Math.floor(c / 0.21) * 11.3 : -17;
      o.pitch = (Math.floor(u / 2.1) % 3) * 3.5;
      break;
    }
    case "tuavez": {
      const c = u % 3.2, pulo = c < 0.5 ? Math.sin((c / 0.5) * Math.PI) : 0;
      o.y = -7 * pulo;
      o.roll = -10 * pulo;
      break;
    }
    case "feliz": {
      const c = u % 2.6;
      o.y = c < 0.7 ? -10 * Math.abs(Math.sin((c / 0.7) * 2 * Math.PI)) : 0;
      o.roll = Math.sin(u * 2.4) * 3;
      break;
    }
    case "piscadinha":
      o.roll = Math.sin(t * 1.4) * 2;
      break;
    case "preocupada": {
      const c = u % 4;
      o.yaw = c < 2.4 ? 20 : 0;
      o.pitch = c < 2.4 ? 10 : -6;
      break;
    }
    // "seria" encara sem piscar o corpo, e "cochilando" não gasta nada.
  }
  return o;
}

/* --- as formas -------------------------------------------------------- */

const canais = (c: string) =>
  c[0] === "#" ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g)!.map(Number);
function mistura(a: string, b: string, t: number): string {
  const B = canais(b);
  return `rgb(${canais(a).map((v, i) => Math.round(v + (B[i] - v) * t)).join()})`;
}

export type Atributos = Record<string, string | number>;
export type Formas = {
  tudo: Atributos;
  corpo: Atributos;
  lados: { cilio: Atributos; olho: Atributos; bochecha: Atributos }[];
};

const n2 = (v: number) => Number(v.toFixed(2));

/**
 * A pose vira desenho.
 *
 * `abre` = 1 de olho aberto, 0 no meio de uma piscada.
 * `nasce` = de 0 a 1, o pingo quadrado do "ive" pula, cresce e clareia até
 * virar o rosto; null = já nasceu.
 */
export function formas(v: Pose, abre = 1, nasce: number | null = null): Formas {
  let claro = prende(v.claro, 0, 1);
  let tam = 100, canto = 100, sobe = 0, gira = 0, visivel = 1;
  if (nasce !== null) {
    const n = nasce, cresce = pouso((n - 0.3) / 0.34);
    tam = 15 + 85 * cresce;
    canto = tam * pouso((n - 0.3) / 0.22);
    sobe = n < 0.3 ? -58 * Math.sin((n / 0.3) * Math.PI) : 0;
    gira = n < 0.3 ? 180 * suave(n / 0.3) : 0;
    claro *= suave((n - 0.34) / 0.22);
    visivel = n > 0.6 ? 1 : 0;
    // abre os olhos, pisca uma vez e fica
    abre *= n < 0.6 ? 0 : n < 0.72 ? suave((n - 0.6) / 0.12)
      : n < 0.78 ? 1 - suave((n - 0.72) / 0.06) : suave((n - 0.78) / 0.12);
  }
  const cor = (k: keyof typeof ROXA) => mistura(ROXA[k], BRANCA[k], claro);

  /** Gira o ponto como se ele estivesse numa bola: o lado que se afasta afina. */
  const bola = (x: number, y: number) => {
    const f0 = Math.asin(y / 100), a0 = Math.asin(x / (100 * Math.cos(f0)));
    const a = a0 + v.yaw * RAD, f = f0 + v.pitch * RAD;
    return {
      x: 100 * Math.sin(a) * Math.cos(f), y: 100 * Math.sin(f),
      sx: Math.max(0.2, Math.cos(a) / Math.cos(a0)), sy: Math.cos(f) / Math.cos(f0),
    };
  };

  const lado = (s: -1 | 1) => {
    const k = s < 0 ? "e" : "d";
    const g = (nome: string) => v[(k + nome) as keyof Pose];
    const c = bola(s * OLHO.x, OLHO.y);
    const r = Math.max(1.6, g("r") * (0.42 + 0.58 * abre)) * Math.min(1, c.sx + 0.1);
    const mw = Math.max(0.1, (OLHO.w * g("w") * c.sx) / 2 - r);
    const mh = Math.max(0, ((OLHO.h * g("h") * c.sy) / 2) * abre - r);
    const tl = g("tilt") * abre;
    const fora = Math.min(mh, -mh + Math.max(0, -tl)), dentro = Math.min(mh, -mh + Math.max(0, tl));
    const xo = s * mw, arco = g("arco") * 2, cy = c.y + g("dy") + (1 - abre) * 5;
    const meio = (y1: number, y2: number) => n2((y1 + y2) / 2 - arco);
    const b = bola(s * BOCHECHA.x, BOCHECHA.y + v.bDy);
    const bw = BOCHECHA.w * v.bW * b.sx, bh = BOCHECHA.h + v.cora * 1.4;
    const cora = prende(v.cora, 0, 1);
    return {
      olho: {
        transform: `translate(${n2(c.x)} ${n2(cy)})`,
        fill: cor("olho"), stroke: cor("olho"), strokeWidth: n2(2 * r), opacity: visivel,
        d: `M${n2(xo)} ${n2(fora)}Q0 ${meio(fora, dentro)} ${n2(-xo)} ${n2(dentro)}` +
           `L${n2(-xo)} ${n2(mh)}Q0 ${meio(mh, mh)} ${n2(xo)} ${n2(mh)}Z`,
      },
      cilio: {
        x: 0, y: -2.1, width: n2(r + 6.2 * Math.min(1, c.sx)), height: 4.2, rx: 1,
        fill: cor("cilio"), opacity: visivel,
        transform: `translate(${n2(c.x + xo)} ${n2(cy + fora)}) scale(${s} 1) rotate(${n2(-g("cil"))})`,
      },
      bochecha: {
        x: n2(b.x - bw / 2), y: n2(b.y - bh / 2), width: n2(bw), height: n2(bh), rx: 1.2, opacity: visivel,
        fill: mistura(mistura(ROXA.boch, ROXA.cora, cora), mistura(BRANCA.boch, BRANCA.cora, cora), claro),
      },
    };
  };

  return {
    tudo: { transform: `translate(0 ${n2(v.y + sobe)}) rotate(${n2(v.roll + gira)})` },
    corpo: { x: -tam, y: -tam, width: 2 * tam, height: 2 * tam, rx: canto, fill: cor("cara") },
    lados: [lado(-1), lado(1)],
  };
}

/* --- para onde ela olha ------------------------------------------------ */

/** A pose chegou onde ia? Então não há o que desenhar até o próximo salto. */
export function assentou(v: Pose, vel: Partial<Pose>, meta: Pose): boolean {
  return (Object.keys(meta) as (keyof Pose)[]).every(
    (k) => Math.abs(meta[k] - v[k]) < 0.02 && Math.abs(vel[k] ?? 0) < 0.05);
}

/** Passado este tempo (ms) sem novidade, ela volta a olhar em volta. */
const INTERESSE = 4000;
let alvo: { x: number; y: number; desde: number } | null = null;

/** Enquanto a coisa se mexe (ms), o olhar precisa de todos os quadros da tela. */
const SEGUINDO = 500;
const acordar = new Set<() => void>();

/** Um ponto da janela que chamou a atenção dela: o mouse, ou o texto escrito. */
export function olharPara(x: number, y: number): void {
  alvo = { x, y, desde: performance.now() };
  acordar.forEach((f) => f());
}

/** Avisa na hora que algo se mexeu: parada, ela só espia de vez em quando. */
export function aoOlhar(f: () => void): () => void {
  acordar.add(f);
  return () => acordar.delete(f);
}

export const seguindo = (): boolean => !!alvo && performance.now() - alvo.desde < SEGUINDO;

export function soltarOlhar(): void {
  alvo = null;
}

/** O quanto virar para olhar o alvo, com o rosto centrado em (cx, cy). */
export function olhar(cx: number, cy: number): { yaw: number; pitch: number } {
  if (!alvo || performance.now() - alvo.desde > INTERESSE) return { yaw: 0, pitch: 0 };
  const dx = alvo.x - cx, dy = alvo.y - cy, longe = Math.hypot(dx, dy) || 1;
  const forca = Math.min(1, longe / 320);
  return { yaw: (dx / longe) * forca * 30, pitch: (dy / longe) * forca * 22 };
}
