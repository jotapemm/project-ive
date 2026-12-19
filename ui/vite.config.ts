import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// O proxy manda /api pro servidor Python. Assim o navegador enxerga tudo
// na mesma origem e CORS nem entra na história durante o desenvolvimento.
// (O servidor tem CORS configurado também, para quando o cliente for o
// React Native e não puder passar por proxy nenhum.)
// Porta da API: 8010, a menos que a variável IVE_API_PORTA diga outra
// (a mesma do --port do uvicorn). Serve para quando outro projeto já está
// na 8010, ou quando o Windows deixa um socket órfão preso nela depois
// que o processo morre.
const API = Number(process.env.IVE_API_PORTA ?? 8010);

export default defineConfig({
  plugins: [react()],
  // Fonte pequena não vira "data:" dentro do CSS: o app de Windows só deixa
  // a tela carregar arquivo (ver SO_NOSSO, em app/principal.mjs).
  build: {
    assetsInlineLimit: 0,
    // Duas páginas: a janela e a ilha do topo da tela.
    rollupOptions: { input: ["index.html", "ilha.html"] },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${API}`,
        changeOrigin: true,
        rewrite: (caminho) => caminho.replace(/^\/api/, ""),
      },
    },
  },
});
