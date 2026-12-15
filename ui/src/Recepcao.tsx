/**
 * A chegada: a marca e a saudação, antes da primeira mensagem.
 *
 * A IVE não pergunta mais o nome aqui. Quem recebe a pessoa é a entrada
 * (Entrada.tsx), e nesta tela ela já chega conhecida — então a saudação é
 * sempre uma saudação, nunca um formulário.
 *
 * `data-calma` avisa as ondas do fundo para acalmarem atrás do texto.
 */

import { useMemo } from "react";
import { saudacao } from "./frases";
import { Marca } from "./Marca";

export function Recepcao({ nome }: { nome: string }) {
  const frase = useMemo(() => saudacao(nome), [nome]);

  return (
    <div className="recepcao">
      <div className="sobe" data-calma>
        <Marca altura={40} />
      </div>
      <h1 className="sobe" data-calma>
        {frase}
      </h1>
    </div>
  );
}
