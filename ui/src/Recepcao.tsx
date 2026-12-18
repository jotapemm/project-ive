/**
 * A chegada: o rosto e a saudação, antes da primeira mensagem.
 *
 * Na primeira vez em que esta tela aparece, o pingo roxo do "ive" pula,
 * cresce e vira o rosto. Uma vez por abertura: em toda conversa nova
 * cansaria.
 *
 * `data-calma` avisa as ondas do fundo para acalmarem atrás do texto.
 */

import { useEffect, useMemo, useState } from "react";
import type { Expressao } from "./cara";
import { Frase } from "./Frase";
import { saudacao } from "./frases";
import { Rosto } from "./Rosto";

let jaNasceu = false;

export function Recepcao({ nome, expressao }: { nome: string; expressao: Expressao }) {
  const frase = useMemo(() => saudacao(nome), [nome]);
  const [nasce] = useState(!jaNasceu);
  useEffect(() => {
    jaNasceu = true;
  }, []);

  return (
    <div className="recepcao">
      <div data-calma>
        <Rosto expressao={expressao} tamanho={124} nasce={nasce} />
      </div>
      <h1 className="sobe" data-calma>
        <Frase>{frase}</Frase>
      </h1>
    </div>
  );
}
