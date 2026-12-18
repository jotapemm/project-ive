/** O atalho da ilha: das teclas para o formato do Electron, e de volta. */

type Teclas = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const ESPECIAIS: Record<string, string> = { Space: "Space", Enter: "Enter", Home: "Home", End: "End", Insert: "Insert" };
const MODIFICADORAS = /^(Control|Alt|Shift|Meta)(Left|Right)$/;

/** O nome da tecla no Electron. `code`, e não `key`: com Alt, "i" vira outra letra. */
function nome(code: string): string | null {
  return /^Key([A-Z])$/.exec(code)?.[1] ?? /^Digit(\d)$/.exec(code)?.[1]
    ?? (/^F([1-9]|1\d|2[0-4])$/.test(code) ? code : ESPECIAIS[code] ?? null);
}

/** null = ainda falta tecla. Pede duas modificadoras, para não tomar o Ctrl + C. */
export function lerTeclas(e: Teclas): { teclas: string } | { motivo: string } | null {
  if (MODIFICADORAS.test(e.code)) return null;
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  const tecla = nome(e.code);
  if (!tecla || e.metaKey || (mods.length < 2 && !/^F\d/.test(tecla)))
    return { motivo: "Use duas entre Ctrl, Alt e Shift, mais uma letra ou número. Ou uma tecla de F1 a F12." };
  return { teclas: [...mods, tecla].join("+") };
}

export const porExtenso = (teclas: string) =>
  teclas.split("+").map((t) => ({ Control: "Ctrl", Space: "Espaço" })[t] ?? t).join(" + ");
