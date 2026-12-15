/**
 * A chegada: a marca e a saudação, antes da primeira mensagem.
 *
 * Na primeira vez a IVE não sabe com quem fala, então a saudação é a
 * pergunta. A caixa embaixo já funciona: o nome é gentileza, não portão.
 *
 * `data-calma` avisa as ondas do fundo para acalmarem atrás do texto.
 */

import { useMemo, useState } from "react";
import { saudacao } from "./frases";
import { Marca } from "./Marca";

export function Recepcao({
  nome,
  aoDizerNome,
}: {
  nome: string;
  aoDizerNome: (nome: string) => void;
}) {
  const frase = useMemo(() => saudacao(nome), [nome]);
  const [digitado, setDigitado] = useState("");

  return (
    <div className="recepcao">
      <div className="sobe" data-calma>
        <Marca altura={40} />
      </div>
      <h1 className="sobe" data-calma>
        {nome ? frase : "Oi, eu sou a IVE. Como te chamo?"}
      </h1>
      {!nome && (
        <form
          className="apresentar sobe"
          data-calma
          onSubmit={(e) => {
            e.preventDefault();
            if (digitado.trim()) aoDizerNome(digitado);
          }}
        >
          <input
            value={digitado}
            onChange={(e) => setDigitado(e.target.value)}
            placeholder="Seu nome"
            aria-label="Seu nome"
            autoComplete="given-name"
            maxLength={40}
          />
          <button disabled={!digitado.trim()}>Guardar</button>
        </form>
      )}
    </div>
  );
}
