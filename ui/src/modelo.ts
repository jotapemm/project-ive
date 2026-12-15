import type * as api from "./api";

/**
 * O modelo da vez: o que a pessoa escolheu ou, sem escolha, o do .env. É
 * procurado na lista a cada vez, e não guardado, porque ela muda: quem abre
 * o Ollama depois da tela passa de "não está pronto" para "pronto".
 *
 * O que ele NUNCA faz é trocar de motor por conta própria. Passar do
 * computador para a nuvem manda dado para fora e custa dinheiro: isso só
 * acontece se a pessoa escolher.
 */
export function modeloDaVez(
  s: Pick<api.Saude, "motor" | "modelo" | "modelo_local" | "modelos"> | null,
  escolhido: api.Modelo | null,
): api.Modelo | null {
  if (!s) return null;
  if (escolhido)
    return (
      s.modelos.find((m) => m.motor === escolhido.motor && m.modelo === escolhido.modelo) ?? {
        ...escolhido,
        pronto: false,
        motivo: "Este modelo não está disponível agora. Abra o Ollama ou escolha outro.",
      }
    );
  const doMotor = s.modelos.filter((m) => m.motor === s.motor);
  const padrao = s.motor === "local" ? s.modelo_local : s.modelo;
  return doMotor.find((m) => m.modelo === padrao) ?? doMotor[0] ?? null;
}
