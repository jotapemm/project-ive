import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import * as escolha from "./escolha";
import "./estilo.css";

escolha.guardar(null); // o modelo escolhido vale até fechar o programa

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
