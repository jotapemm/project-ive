/*
 * Liga o Python da IVE, vigia e desliga.
 *
 * Não importa nada do Electron de propósito: o que decide quando religar e
 * quando desistir é testável sem abrir janela (testes/servidor.test.mjs).
 *
 *   abrindo ──► pronto ──(caiu)──► abrindo ──► pronto
 *      │                              │
 *      └────────► falhou ◄────────────┘  (caiu de novo em menos de 1 minuto)
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { createWriteStream, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";

const VEJA = "O registro mostra o que aconteceu.";

export class Servidor extends EventEmitter {
  estado = { fase: "abrindo", motivo: "" };
  porta = 0;
  /** Novo a cada abertura do app. Ver ive/cracha.py. */
  cracha = randomBytes(32).toString("hex");

  #op;
  #processo = null;
  #registro = null;
  #ligando = null;
  #quedas = 0;
  #prontoDesde = 0;
  #parando = false;

  constructor({
    raiz,
    registro,
    ambiente = process.env,
    ligar = spawn,
    buscar = fetch,
    existe = existsSync,
    agora = Date.now,
    prazo = 90_000, // a primeira abertura do dia, com antivírus, é lenta
    estavel = 60_000,
    espera = 5_000,
  }) {
    super();
    this.#op = { raiz, registro, ambiente, ligar, buscar, existe, agora, prazo, estavel, espera };
  }

  /** Termina quando o Python está pronto ou quando se desistiu. Nunca lança. */
  iniciar() {
    // Dois cliques em "Tentar de novo" não podem ligar dois servidores.
    this.#ligando ??= this.#ligar().finally(() => (this.#ligando = null));
    return this.#ligando;
  }

  tentar() {
    if (this.estado.fase === "pronto") return Promise.resolve();
    this.#quedas = 0;
    return this.iniciar();
  }

  async parar() {
    this.#parando = true;
    const p = this.#processo;
    if (p) {
      const saiu = new Promise((ok) => p.once("exit", ok));
      p.stdin.end(); // é o sinal combinado com ive/app.py
      if ((await Promise.race([saiu, dormir(this.#op.espera, "demorou")])) === "demorou") {
        p.kill();
        await saiu;
      }
    }
    await new Promise((ok) => (this.#registro ? this.#registro.end(ok) : ok()));
    this.#registro = null;
  }

  #mudar(fase, motivo = "") {
    if (this.#parando) return;
    this.estado = { fase, motivo };
    this.emit("estado", this.estado);
  }

  async #ligar() {
    if (this.estado.fase !== "abrindo") this.#mudar("abrindo");
    const { raiz, registro, ambiente, ligar, existe, prazo } = this.#op;
    const python = ambiente.IVE_PYTHON || join(raiz, ".venv", "Scripts", "python.exe");
    if (!existe(python)) {
      this.#mudar("falhou", `Não achei o Python da iVE em ${python}. `
        + "Faça a instalação do README e tente de novo.");
      return;
    }

    if (!this.#registro) {
      this.#registro = createWriteStream(registro); // recomeça a cada abertura do app
      this.#registro.on("error", () => {}); // disco cheio não derruba a IVE
    }
    let p;
    try {
      p = ligar(python, ["-m", "ive.app"], {
        cwd: raiz,
        env: { ...ambiente, IVE_CRACHA: this.cracha, PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (erro) {
      this.#mudar("falhou", `O Windows não deixou abrir ${python} (${erro.code}).`);
      return;
    }
    this.#processo = p;
    p.stdin.on("error", () => {}); // o processo morreu antes de ouvir o fim
    for (const saida of [p.stdout, p.stderr])
      saida.on("data", (pedaco) => this.#registro?.write(pedaco));

    const desistir = new AbortController();
    let pronto = false;
    const morreu = new Promise((ok) => {
      const sair = () => {
        if (this.#processo === p) this.#processo = null;
        ok("morreu");
        if (pronto) this.#caiu();
      };
      p.once("exit", sair);
      p.once("error", sair); // nem chegou a existir
    });
    const fim = await Promise.race([
      this.#esperarPronto(p, desistir.signal),
      morreu,
      dormir(prazo, "demorou", { signal: desistir.signal }),
    ]);
    desistir.abort();

    if (fim === "pronto") {
      pronto = true;
      this.#prontoDesde = this.#op.agora();
      this.#mudar("pronto");
    } else if (fim === "demorou") {
      p.kill();
      this.#mudar("falhou", `A iVE demorou demais para abrir. ${VEJA}`);
    } else {
      this.#mudar("falhou", `A iVE fechou sozinha enquanto abria. ${VEJA}`);
    }
  }

  async #esperarPronto(p, sinal) {
    this.porta = await new Promise((ok) => {
      let texto = "";
      const ler = (pedaco) => {
        texto += pedaco;
        const achou = texto.match(/^IVE_PORTA=(\d+)\r?\n/m);
        if (!achou) return;
        p.stdout.off("data", ler);
        ok(Number(achou[1]));
      };
      p.stdout.on("data", ler);
    });
    while (!sinal.aborted) {
      try {
        const r = await this.#op.buscar(`http://127.0.0.1:${this.porta}/saude`, {
          headers: { "X-IVE-Cracha": this.cracha },
          signal: sinal,
        });
        if (r.ok) return "pronto";
      } catch {
        /* a porta existe, mas o servidor ainda está carregando */
      }
      await dormir(100);
    }
    return "desistiu";
  }

  #caiu() {
    if (this.#parando) return;
    if (this.#op.agora() - this.#prontoDesde >= this.#op.estavel) this.#quedas = 0;
    this.#quedas += 1;
    if (this.#quedas > 1) {
      this.#mudar("falhou", `A iVE caiu duas vezes seguidas. ${VEJA}`);
      return;
    }
    this.#mudar("abrindo");
    // Se caiu no instante em que ficou pronto, a ligação anterior ainda não
    // terminou de se despedir, e iniciar() devolveria ela em vez de religar.
    Promise.resolve(this.#ligando).then(() => this.iniciar());
  }
}
