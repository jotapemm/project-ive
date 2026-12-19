/*
 * O vigia do Python, com um processo de mentira no lugar dele.
 *
 * O que se prova aqui é a decisão: quando religar, quando desistir e o que
 * dizer. O Python de verdade é testado em tests/test_app.py.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { Servidor } from "../servidor.mjs";

class Processo extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  morto = false;
  constructor() {
    super();
    this.stdin.on("finish", () => this.obediente && this.cair(0));
  }
  obediente = true;
  cair(codigo = 1) {
    if (this.morto) return;
    this.morto = true;
    this.emit("exit", codigo);
  }
  kill() {
    this.matado = true;
    this.cair(null);
  }
}

function montar(opcoes = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "ive-"));
  const ligados = [];
  const relogio = { agora: 1_000_000 };
  const servidor = new Servidor({
    raiz: "C:\\Área de Trabalho\\.IVE\\project ive",
    registro: join(pasta, "servidor.log"),
    ambiente: { PATH: "x" },
    existe: () => true,
    agora: () => relogio.agora,
    ligar: (comando, args, op) => {
      const p = new Processo();
      ligados.push({ comando, args, op, p });
      // a porta sai no meio de outras linhas, e partida em dois pedaços
      setImmediate(() => {
        if (opcoes.mudo) return;
        p.stdout.write("carregando\nIVE_POR");
        p.stdout.write("TA=4321\n");
      });
      return p;
    },
    buscar: async () => ({ ok: true }),
    espera: 20,
    ...opcoes.servidor,
  });
  return { servidor, ligados, relogio, registro: join(pasta, "servidor.log") };
}

const ate = async (condicao) => {
  for (let i = 0; i < 400 && !condicao(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(condicao(), "não aconteceu a tempo");
};

test("liga o Python do projeto e fica pronto", async () => {
  const { servidor, ligados } = montar();
  const fases = [];
  servidor.on("estado", (e) => fases.push(e.fase));
  await servidor.iniciar();
  assert.equal(servidor.estado.fase, "pronto");
  assert.equal(servidor.porta, 4321);
  assert.deepEqual(fases, ["pronto"]);
  const { comando, args, op } = ligados[0];
  assert.equal(comando, "C:\\Área de Trabalho\\.IVE\\project ive\\.venv\\Scripts\\python.exe");
  assert.deepEqual(args, ["-m", "ive.app"]);
  assert.equal(op.cwd, "C:\\Área de Trabalho\\.IVE\\project ive");
});

test("o crachá vai pelo ambiente e nunca pela linha de comando", async () => {
  const { servidor, ligados } = montar();
  await servidor.iniciar();
  assert.match(servidor.cracha, /^[0-9a-f]{64}$/);
  assert.equal(ligados[0].op.env.IVE_CRACHA, servidor.cracha);
  assert.equal(ligados[0].op.env.PATH, "x");
  assert.ok(!ligados[0].args.join(" ").includes(servidor.cracha));
  assert.notEqual(montar().servidor.cracha, servidor.cracha);
});

test("pergunta a saúde com o crachá, até responder", async () => {
  const pedidos = [];
  const { servidor } = montar({
    servidor: {
      buscar: async (url, op) => {
        pedidos.push([url, op.headers["X-IVE-Cracha"]]);
        if (pedidos.length < 3) throw new Error("ainda não");
        return { ok: true };
      },
    },
  });
  await servidor.iniciar();
  assert.equal(pedidos.length, 3);
  assert.deepEqual(pedidos[0], ["http://127.0.0.1:4321/saude", servidor.cracha]);
});

test("sem o Python do projeto, diz o que falta e onde", async () => {
  const { servidor, ligados } = montar({ servidor: { existe: () => false } });
  await servidor.iniciar();
  assert.equal(servidor.estado.fase, "falhou");
  assert.match(servidor.estado.motivo, /\.venv\\Scripts\\python\.exe/);
  assert.equal(ligados.length, 0);
});

test("o Python que nem abre vira explicação, e não tentativa sem fim", async () => {
  const { servidor, ligados } = montar({ mudo: true });
  const pronto = servidor.iniciar();
  await ate(() => ligados.length === 1);
  ligados[0].p.cair(1);
  await pronto;
  assert.equal(servidor.estado.fase, "falhou");
  assert.equal(ligados.length, 1);
});

test("Python que o Windows se recusa a abrir vira explicação", async () => {
  // o spawn de verdade, com um arquivo que não é programa: ele lança na hora
  const pasta = mkdtempSync(join(tmpdir(), "ive-"));
  const estragado = join(pasta, "python.exe");
  writeFileSync(estragado, "não sou um programa");
  const servidor = new Servidor({
    raiz: pasta, registro: join(pasta, "r.log"), ambiente: { ...process.env, IVE_PYTHON: estragado },
  });
  await servidor.iniciar();
  assert.equal(servidor.estado.fase, "falhou");
  assert.ok(servidor.estado.motivo.includes(estragado));
  await servidor.parar();
});

test("mudo além do prazo: falha e não deixa o processo para trás", async () => {
  const { servidor, ligados } = montar({ mudo: true, servidor: { prazo: 30 } });
  await servidor.iniciar();
  assert.equal(servidor.estado.fase, "falhou");
  assert.ok(ligados[0].p.morto);
});

test("cai uma vez: religa sozinho", async () => {
  const { servidor, ligados } = montar();
  await servidor.iniciar();
  ligados[0].p.cair();
  assert.equal(servidor.estado.fase, "abrindo");
  await ate(() => servidor.estado.fase === "pronto");
  assert.equal(ligados.length, 2);
});

test("cai de novo em seguida: para e explica", async () => {
  const { servidor, ligados, relogio } = montar();
  await servidor.iniciar();
  ligados[0].p.cair();
  await ate(() => servidor.estado.fase === "pronto");
  relogio.agora += 59_000;
  ligados[1].p.cair();
  assert.equal(servidor.estado.fase, "falhou");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ligados.length, 2);
});

test("cai no instante em que fica pronto: religa mesmo assim", async () => {
  const { servidor, ligados } = montar();
  servidor.once("estado", () => ligados[0].p.cair());
  await servidor.iniciar();
  await ate(() => servidor.estado.fase === "pronto" && ligados.length === 2);
});

test("um minuto de pé perdoa a queda antiga", async () => {
  const { servidor, ligados, relogio } = montar();
  await servidor.iniciar();
  ligados[0].p.cair();
  await ate(() => servidor.estado.fase === "pronto");
  relogio.agora += 60_000;
  ligados[1].p.cair();
  await ate(() => servidor.estado.fase === "pronto");
  assert.equal(ligados.length, 3);
});

test("tentar de novo, depois de desistir, recomeça a conta", async () => {
  const { servidor, ligados } = montar();
  await servidor.iniciar();
  ligados[0].p.cair();
  await ate(() => servidor.estado.fase === "pronto");
  ligados[1].p.cair();
  assert.equal(servidor.estado.fase, "falhou");
  await servidor.tentar();
  assert.equal(servidor.estado.fase, "pronto");
  ligados[2].p.cair();
  await ate(() => servidor.estado.fase === "pronto");
  assert.equal(ligados.length, 4);
});

test("tentar duas vezes ao mesmo tempo liga um Python só", async () => {
  const { servidor, ligados } = montar();
  await Promise.all([servidor.tentar(), servidor.tentar()]);
  assert.equal(ligados.length, 1);
});

test("parar fecha o stdin, espera e não religa", async () => {
  const { servidor, ligados } = montar();
  await servidor.iniciar();
  await servidor.parar();
  assert.ok(ligados[0].p.morto);
  assert.ok(!ligados[0].p.matado, "obedeceu: não precisava matar");
  assert.equal(ligados.length, 1);
});

test("parar mata quem não obedece", async () => {
  const { servidor, ligados } = montar();
  await servidor.iniciar();
  ligados[0].p.obediente = false;
  await servidor.parar();
  assert.ok(ligados[0].p.matado);
});

test("parar no meio da abertura também encerra", async () => {
  const { servidor, ligados } = montar({ mudo: true });
  const abrindo = servidor.iniciar();
  await ate(() => ligados.length === 1);
  await servidor.parar();
  await abrindo;
  assert.ok(ligados[0].p.morto);
  assert.equal(ligados.length, 1);
});

test("o que o Python diz vai para o registro, sem o crachá", async () => {
  const { servidor, ligados, registro } = montar();
  await servidor.iniciar();
  ligados[0].p.stderr.write("deu ruim: ção\n");
  await servidor.parar();
  const texto = readFileSync(registro, "utf8");
  assert.match(texto, /deu ruim: ção/);
  assert.ok(!texto.includes(servidor.cracha));
});
