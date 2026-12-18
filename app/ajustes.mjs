/*
 * O que a pessoa escolheu para o aplicativo, num JSON na pasta de dados dele.
 * O que é da conversa (nome, voz, modo) mora na interface.
 */

import { readFileSync, writeFileSync } from "node:fs";

export const PADRAO = {
  ilha: true,
  atalho: "Control+Alt+I", // Ctrl + Espaço selecionaria a coluna no Excel
  lugar: { monitor: null, fracao: 0.5, descida: 0 }, // ver lugar.mjs
};

const fracao = (v) => v >= 0 && v <= 1;

const SERVE = {
  ilha: (v) => typeof v === "boolean",
  atalho: (v) => typeof v === "string" && v.length > 0 && v.length < 60,
  lugar: (v) => (v?.monitor === null || Number.isFinite(v?.monitor))
    && fracao(v.fracao) && (v.descida === undefined || fracao(v.descida)),
};

const escolher = (bruto) =>
  Object.fromEntries(Object.keys(PADRAO).map((k) => [k, SERVE[k](bruto?.[k]) ? bruto[k] : PADRAO[k]]));

export class Ajustes {
  #arquivo;
  valores;

  constructor(arquivo) {
    this.#arquivo = arquivo;
    let bruto = null;
    try {
      bruto = JSON.parse(readFileSync(arquivo, "utf8"));
    } catch {
      /* primeira vez, ou arquivo estragado */
    }
    this.valores = escolher(bruto);
  }

  mudar(novo) {
    this.valores = escolher({ ...this.valores, ...novo });
    try {
      writeFileSync(this.#arquivo, JSON.stringify(this.valores, null, 2));
    } catch {
      /* disco cheio ou pasta travada: vale até fechar */
    }
    return this.valores;
  }
}
