import { test } from "node:test";
import assert from "node:assert/strict";
import { modeloDaVez } from "../src/modelo.ts";

const m = (motor: string, modelo: string, pronto = true) => ({ motor, modelo, pronto, motivo: "" });
const claude = m("anthropic", "claude-x");
const saude = (motor: string, ...modelos: ReturnType<typeof m>[]) =>
  ({ motor, modelo: "claude-x", modelo_local: "qwen3:4b", modelos });

test("sem escolha, vale o modelo do .env", () => {
  const s = saude("local", m("local", "gemma"), m("local", "qwen3:4b"), claude);
  assert.equal(modeloDaVez(s, null)?.modelo, "qwen3:4b");
  assert.equal(modeloDaVez({ ...s, motor: "anthropic" }, null)?.modelo, "claude-x");
});

test("nunca passa da máquina para a nuvem sozinho", () => {
  assert.equal(modeloDaVez(saude("local", claude), null), null);

  // Escolheu um local, e o Ollama fechou: ele some da lista do servidor.
  const r = modeloDaVez(saude("anthropic", m("local", "qwen3:4b", false), claude), m("local", "gemma"));
  assert.deepEqual([r?.motor, r?.modelo, r?.pronto], ["local", "gemma", false]);
  assert.ok(r?.motivo);
});

test("o escolhido acompanha o que o servidor diz agora", () => {
  const s = saude("local", m("local", "qwen3:4b", false), claude);
  assert.equal(modeloDaVez(s, m("local", "qwen3:4b", true))?.pronto, false);
});
