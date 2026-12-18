/*
 * A página da ilha. Só existe no aplicativo: sem a casca não há quem a ponha
 * por cima dos outros programas.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { casca } from "./casca";
import { Faixa } from "./Faixa";

if (casca)
  createRoot(document.getElementById("raiz")!).render(
    <StrictMode>
      <Faixa casca={casca} />
    </StrictMode>,
  );
