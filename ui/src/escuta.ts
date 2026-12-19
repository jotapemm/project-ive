/**
 * Percebe quando a pessoa parou de falar.
 *
 * O atalho da ilha é de apertar, e não de segurar (o Electron não avisa
 * quando uma tecla sobe), então quem encerra a gravação é o silêncio.
 *
 * "Silêncio" é em relação à sala: o chão é o volume mais baixo ouvido até
 * agora, e voz é o que passa bem dele. Um número fixo falharia perto de um
 * ar-condicionado.
 */

const SILENCIO = 2000; // ms calada depois de falar
const ESPERA = 8000; // ms sem falar nada: desiste
const MAXIMO = 60_000;
const MINIMO = 0.012; // abaixo disto é chiado de microfone, por mais quieta que seja a sala
const ACIMA = 3; // quantas vezes o chão

export type Escuta = "ouvindo" | "acabou" | "nada";

export function criarEscuta() {
  let inicio: number | null = null, ultimaVoz: number | null = null;
  let chao = Infinity;

  return (rms: number, agora: number): Escuta => {
    inicio ??= agora;
    // Desce na hora e sobe bem devagar: a sala pode ficar mais barulhenta.
    chao = rms < chao ? rms : chao + (rms - chao) * 0.0005;
    if (rms > Math.max(MINIMO, chao * ACIMA)) ultimaVoz = agora;

    if (agora - inicio > MAXIMO) return "acabou";
    if (ultimaVoz === null) return agora - inicio > ESPERA ? "nada" : "ouvindo";
    return agora - ultimaVoz > SILENCIO ? "acabou" : "ouvindo";
  };
}
