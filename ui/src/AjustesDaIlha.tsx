/** Os ajustes que só existem no aplicativo de Windows: a ilha e o atalho. */

import { useEffect, useState } from "react";
import { lerTeclas, porExtenso } from "./atalho";
import type { Ajustes, Casca } from "./casca";

const OCUPADO = "Outro programa já usa essas teclas. Escolha outras.";

export function AjustesDaIlha({ casca }: { casca: Casca }) {
  const [a, setA] = useState<Ajustes | null>(null);
  const [gravando, setGravando] = useState(false);
  const [motivo, setMotivo] = useState("");

  useEffect(() => {
    casca.ajustes.ler().then(setA);
    return casca.ao("ajustes", setA);
  }, [casca]);

  if (!a) return null;
  return (
    <section className="ajustes" aria-label="Ajustes da ilha">
      <h2>Ilha</h2>
      <label>
        <input type="checkbox" checked={a.ilha} onChange={(e) => casca.ajustes.mudar({ ilha: e.target.checked })} />
        <span>Mostrar no topo da tela</span>
      </label>
      <div className="atalho">
        <span>Atalho</span>
        <button
          aria-label={gravando ? "Aperte as teclas novas, ou Esc para desistir" : `Atalho: ${porExtenso(a.atalho)}. Trocar`}
          onClick={() => {
            setGravando(true);
            setMotivo("");
          }}
          onBlur={() => setGravando(false)}
          onKeyDown={async (e) => {
            if (!gravando) return;
            if (e.key === "Escape" || e.key === "Tab") return setGravando(false);
            e.preventDefault();
            const lido = lerTeclas(e.nativeEvent);
            if (!lido) return; // ainda segurando o Ctrl
            if ("motivo" in lido) return setMotivo(lido.motivo);
            setGravando(false);
            const { atalhoPronto } = await casca.ajustes.mudar({ atalho: lido.teclas });
            setMotivo(atalhoPronto ? "" : OCUPADO);
          }}
        >
          {gravando ? "Aperte as teclas" : porExtenso(a.atalho)}
        </button>
      </div>
      {(motivo || !a.atalhoPronto) && <p className="situacao" role="alert">{motivo || OCUPADO}</p>}
    </section>
  );
}
