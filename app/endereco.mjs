/*
 * O endereço próprio do app: ive-app://tela/
 *
 *   /api/...    é do Python (a casca repassa, com o crachá)
 *   /_app/...   é da própria casca: estado, tentar de novo, registro
 *   o resto     é arquivo da interface compilada (ui/dist)
 *
 * Um endereço próprio em vez de file:// porque ele conta como seguro (sem
 * isso não há microfone), e em vez de http:// porque assim a tela fala com
 * "/api" igual no navegador, sem conhecer porta nem crachá.
 *
 * Aqui só se decide; quem lê arquivo e chama o Python é o principal.mjs.
 */

import { resolve, sep } from "node:path";

export const ESQUEMA = "ive-app";
export const ORIGEM = `${ESQUEMA}://tela`;

const NADA = { tipo: "nada" };

function nossa(url) {
  try {
    const u = new URL(url);
    return u.protocol === `${ESQUEMA}:` && u.host === "tela" ? u : null;
  } catch {
    return null;
  }
}

export function destino(url, dist) {
  const u = nossa(url);
  if (!u) return NADA;
  if (u.pathname.startsWith("/api/"))
    return { tipo: "api", rota: u.pathname.slice("/api".length) + u.search };
  if (u.pathname.startsWith("/_app/"))
    return { tipo: "casca", nome: u.pathname.slice("/_app/".length) };

  let pedido;
  try {
    pedido = decodeURIComponent(u.pathname);
  } catch {
    return NADA; // "%" solto
  }
  // No Windows, "\" também separa pasta e ":" escolhe disco ou fluxo do
  // arquivo. Nenhum arquivo da interface tem isso no nome.
  if (/[\\:\0]/.test(pedido)) return NADA;

  const base = resolve(dist);
  const caminho = resolve(base, `.${pedido === "/" ? "/index.html" : pedido}`);
  return caminho.startsWith(base + sep) ? { tipo: "arquivo", caminho } : NADA;
}

/** Para onde a tela pode ir: nossa página fica, https abre no navegador. */
export function navegacao(url) {
  if (nossa(url)) return "fica";
  return URL.canParse(url) && new URL(url).protocol === "https:" ? "navegador" : "recusa";
}
