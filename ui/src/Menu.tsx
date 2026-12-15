/**
 * Um menu que abre para cima, preso ao botão que o chamou.
 *
 * Quem usa põe o botão e o <Menu> dentro de um mesmo elemento com a classe
 * `com-menu`. É por ela que o menu sabe o que é "clicar fora": sem isso, o
 * clique no próprio botão fecharia e abriria de novo no mesmo instante.
 *
 * Teclado: setas andam, Home e End vão às pontas, Esc fecha.
 */

import { useEffect, useRef, type ReactNode } from "react";

export function Menu({
  rotulo,
  lado,
  aoFechar,
  children,
}: {
  rotulo: string;
  lado: "esquerda" | "direita";
  /** `voltar` = devolver o foco ao botão. Clique fora não devolve. */
  aoFechar: (voltar: boolean) => void;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;

  const itens = () =>
    Array.from(caixa.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []);

  /*
   * Roda a cada desenho, e não só ao abrir: a lista de modelos se atualiza
   * com o menu aberto, e um item focado que fica indisponível perde o foco.
   * Sem item nenhum, quem recebe é o próprio menu, senão o Esc não chega.
   */
  useEffect(() => {
    const foco = document.activeElement;
    if (!caixa.current?.contains(foco) || foco?.matches(":disabled"))
      (itens()[0] ?? caixa.current)?.focus();
  });

  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const casa = caixa.current?.closest(".com-menu");
      if (!casa?.contains(e.target as Node)) fechar.current(false);
    };
    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, []);

  return (
    <div
      ref={caixa}
      className={`menu ${lado}`}
      role="menu"
      tabIndex={-1}
      aria-label={rotulo}
      onKeyDown={(e) => {
        const lista = itens();
        const aqui = lista.indexOf(document.activeElement as HTMLElement);
        const ir: Record<string, number> = {
          ArrowDown: (aqui + 1) % lista.length,
          ArrowUp: (aqui - 1 + lista.length) % lista.length,
          Home: 0,
          End: lista.length - 1,
        };
        if (e.key in ir) {
          e.preventDefault();
          lista[ir[e.key]]?.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          aoFechar(true);
        } else if (e.key === "Tab") {
          aoFechar(false);
        }
      }}
    >
      {children}
    </div>
  );
}
