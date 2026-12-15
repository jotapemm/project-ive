/**
 * O mar de caracteres atrás da entrada.
 *
 * Fica fora do React de propósito: a caixa solta um anel a CADA letra
 * digitada, e isso não pode virar estado nem render.
 *
 * O nome é mar.ts e não ondas.ts porque no Windows "./Ondas" e "./ondas"
 * são o mesmo caminho, e o import pegaria o arquivo errado.
 */

import { luminancia } from "./tema";

/* --- o que dá pra mexer ---------------------------------------------- */
/* A repetição é o peso no sorteio: & $ # @ somam 10%, i v e 2,5%. */
const SINAIS =
  "0123456789".repeat(9) + ".,/-%".repeat(3) + "&$#@".repeat(3) + "ive";
const CW = 13; // tamanho da célula, em px
const CH = 18;
const QUADRO = 40; // ms entre desenhos: 25 por segundo
const ANEL = { vida: 1.8, passo: 210, borda: 26 }; // s, px/s, px
const CALMA = { borda: 70, piso: 0.1 };
const ROXO = [130, 87, 245]; // o #8257f5 do --acento, no estilo.css

/*
 * Cor e alfa viram degraus. Montar uma string rgba por célula, 9 mil vezes
 * por quadro, custaria mais que o desenho em si. MISTURAS × NIVEIS precisa
 * caber num byte, com o 255 sobrando para REPINTAR.
 */
const NIVEIS = 32;
const ALFA_MAX = 0.55;
const MISTURAS = 7;
const MISTURA_MAX = 0.88;
const REPINTAR = 255;

/* --- o que vem de fora ----------------------------------------------- */

const menosMovimento = matchMedia("(prefers-reduced-motion: reduce)");
const agora = () => performance.now() / 1000;

let aneis: { x: number; y: number; t: number }[] = [];
let mare = -Infinity;
let marePendente = false;

/** Anel que nasce em (x, y), em coordenadas da janela. */
export function soltarOnda(x: number, y: number): void {
  if (menosMovimento.matches) return;
  // A limpeza é aqui, e não no desenho: com a conversa aberta ninguém
  // desenha, e a lista cresceria uma letra por vez, para sempre.
  const t = agora();
  aneis = aneis.filter((a) => t - a.t < ANEL.vida);
  aneis.push({ x, y, t });
}

/** A crista que sobe de baixo para cima. */
export function subirMare(): void {
  // Só um aviso: quem marca a hora é o primeiro quadro desenhado. Assim a
  // crista não se perde se o canvas ainda não montou.
  if (!menosMovimento.matches) marePendente = true;
}

/* --- o desenho ------------------------------------------------------- */

const sortear = () => SINAIS[Math.floor(Math.random() * SINAIS.length)];
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const escala = () => Math.min(devicePixelRatio || 1, 2);

/** Liga o mar neste canvas. Devolve a função que desliga tudo. */
export function ligar(cv: HTMLCanvasElement): () => void {
  const cx = cv.getContext("2d");
  if (!cx) return () => {};
  const parado = menosMovimento.matches;

  let dpr = 0, alt = 0, cols = 0;
  let letras: string[] = [];
  let pintado = new Uint8Array(0); // o degrau que já está na tela
  let abafa = new Float32Array(0); // 1 = onda cheia, 0.1 = atrás do texto
  let caixas: number[][] = [];
  let claro = false;
  let cores: string[] = [];
  const baldes = Array.from({ length: MISTURAS * NIVEIS }, (): number[] => []);

  function lerCores() {
    const raiz = getComputedStyle(document.documentElement);
    const texto = raiz.getPropertyValue("--texto").trim();
    // O tema já decidiu o lado ao escolher o texto; comparar os dois evita
    // repetir aqui o número da virada.
    claro = luminancia(raiz.getPropertyValue("--fundo").trim()) > luminancia(texto);
    const base = rgb(texto);
    cores = baldes.map((_, k) => {
      const m = (Math.floor(k / NIVEIS) / (MISTURAS - 1)) * MISTURA_MAX;
      const cor = base.map((v, i) => {
        const acento = ROXO[i] * 0.74 + v * 0.26;
        return Math.round(v + (acento - v) * m);
      });
      return `rgba(${cor},${((k % NIVEIS) / (NIVEIS - 1)) * ALFA_MAX})`;
    });
    pintado.fill(REPINTAR);
  }

  /** Relê as zonas calmas. Devolve se alguma coisa saiu do lugar. */
  function acalmar(obrigar = false): boolean {
    const antes = caixas.join();
    // Sumindo, vale a última leitura: a saudação já saiu da tela, e a onda
    // encheria o buraco dela bem em cima da conversa que está entrando.
    if (!cv.classList.contains("ondas-some")) {
      caixas = [...document.querySelectorAll("[data-calma]")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map((r) => [r.left - CW, r.top - CH, r.right, r.bottom]);
    }
    if (!obrigar && caixas.join() === antes) return false;

    for (let i = 0; i < abafa.length; i++) {
      const px = (i % cols) * CW;
      const py = Math.floor(i / cols) * CH;
      let m = 1;
      for (const [esq, topo, dir, base] of caixas) {
        const dx = Math.max(esq - px, 0, px - dir);
        const dy = Math.max(topo - py, 0, py - base);
        m = Math.min(m, Math.sqrt(dx * dx + dy * dy) / CALMA.borda);
      }
      abafa[i] = Math.max(CALMA.piso, m);
    }
    return true;
  }

  function desenhar() {
    // Parado, a hora é fixa: repintar por causa da cor não pode mudar o
    // desenho de lugar.
    const s = parado ? 7 : agora();
    if (marePendente) {
      marePendente = false;
      mare = s;
    }
    const frente = alt - (s - mare) * alt * 1.5;
    const crista = Math.max(80, alt * 0.17);
    const vivos = aneis.filter((a) => s - a.t < ANEL.vida);
    const fraco = claro ? 0.05 : 0.035;
    const forte = claro ? 0.5 : 0.46;

    if (!parado) {
      for (let k = letras.length / 100; k > 0; k--) {
        const i = Math.floor(Math.random() * letras.length);
        letras[i] = sortear();
        pintado[i] = REPINTAR;
      }
    }

    for (let i = 0, y = 0; i < letras.length; y++) {
      const py = y * CH;
      const dobra = s * 0.7 + Math.sin(py * 0.013 + s * 0.35) * 1.6;
      const fase = py * 0.024 - s * 0.9;
      const subindo = Math.max(0, 1 - Math.abs(py - frente) / crista) * 0.9;

      for (let x = 0; x < cols; x++, i++) {
        const px = x * CW;
        const o = Math.sin(px * 0.011 + dobra) + Math.sin(fase + px * 0.005) * 0.8;
        let q = Math.max(0, (o + 0.35) / 2.15) ** 2.4 + subindo;
        for (const a of vivos) {
          const idade = s - a.t;
          const dist = Math.sqrt((px - a.x) ** 2 + (py - a.y) ** 2);
          const fora = Math.abs(dist - idade * ANEL.passo) / ANEL.borda;
          if (fora < 1) q += (1 - fora) * (1 - idade / ANEL.vida) * 0.8;
        }
        q = Math.min(1, q);

        const alfa = (fraco + q * forte) * abafa[i];
        const mistura = Math.max(0, q - 0.45) * 1.6;
        const degrau =
          Math.round((mistura / MISTURA_MAX) * (MISTURAS - 1)) * NIVEIS +
          Math.round((alfa / ALFA_MAX) * (NIVEIS - 1));

        // Só entra quem mudou: num quadro comum são 2 de cada 10 células.
        if (degrau === pintado[i]) continue;
        pintado[i] = degrau;
        baldes[degrau].push(i);
        cx!.clearRect(px, py, CW, CH);
      }
    }

    baldes.forEach((balde, k) => {
      if (!balde.length) return;
      cx!.fillStyle = cores[k];
      // O recuo de 3px deixa a letra longe da beirada: com a tela do Windows
      // em 125% a célula cai em meio pixel, e o clearRect deixaria rastro.
      for (const i of balde) {
        cx!.fillText(letras[i], (i % cols) * CW + 3, Math.floor(i / cols) * CH + 3);
      }
      balde.length = 0;
    });
  }

  function medir() {
    const antes = letras, colsAntes = cols;
    dpr = escala();
    alt = cv.clientHeight;
    cols = Math.ceil(cv.clientWidth / CW);
    // Mexer no tamanho apaga o canvas E esquece fonte e transformação.
    cv.width = Math.round(cv.clientWidth * dpr);
    cv.height = Math.round(alt * dpr);
    cx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx!.font = "12px ui-monospace, Consolas, monospace";
    cx!.textBaseline = "top";

    // Quem já estava na tela fica. Sortear tudo de novo a cada pixel
    // arrastado faria a janela inteira chiar.
    letras = Array.from({ length: cols * Math.ceil(alt / CH) }, (_, i) => {
      const x = i % cols;
      return (x < colsAntes && antes[Math.floor(i / cols) * colsAntes + x]) || sortear();
    });
    pintado = new Uint8Array(letras.length).fill(REPINTAR);
    abafa = new Float32Array(letras.length);
    acalmar(true);
    // Já, e não no próximo quadro: entre um e outro a tela ficaria vazia.
    desenhar();
  }

  lerCores();
  // O observador avisa uma vez ao ligar, e é esse aviso que faz a 1ª medida.
  const tamanho = new ResizeObserver(medir);
  tamanho.observe(cv);
  const tema = new MutationObserver(() => {
    lerCores();
    desenhar();
  });
  tema.observe(document.documentElement, { attributeFilter: ["style"] });

  // Serve também ao modo parado: se a barra recolhe, a zona calma tem que ir
  // junto com o texto. Lá ele só repinta quando algo saiu do lugar.
  const espia = setInterval(() => {
    // Trocar de monitor muda a densidade sem mudar o tamanho da janela.
    if (escala() !== dpr) medir();
    else if (acalmar() && parado) desenhar();
  }, 100);

  let quadro = 0, ultimo = 0;
  const passo = (ms: number) => {
    quadro = requestAnimationFrame(passo);
    if (ms - ultimo < QUADRO) return;
    // Guarda a sobra: numa tela de 60 Hz, zerar aqui daria 20 por segundo.
    ultimo = ms - ((ms - ultimo) % QUADRO);
    desenhar();
  };
  if (!parado) quadro = requestAnimationFrame(passo);

  return () => {
    cancelAnimationFrame(quadro);
    clearInterval(espia);
    tamanho.disconnect();
    tema.disconnect();
  };
}
