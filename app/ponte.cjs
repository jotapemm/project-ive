/*
 * A ponte entre as telas e a casca: window.ive. Só o que as telas usam, e
 * nada do Node nem do Electron passa por aqui. O formato está em
 * ui/src/casca.ts.
 *
 * É .cjs porque a tela roda isolada (sandbox), e lá o Electron não aceita
 * módulo no preload.
 */
const { contextBridge, ipcRenderer } = require("electron");

const diz = (canal) => (...args) => ipcRenderer.send(canal, ...args);
const OUVE = ["atalho", "cancelar", "foco", "ajustes", "lugar"];

contextBridge.exposeInMainWorld("ive", {
  ilha: {
    tamanho: (largura, altura) => ipcRenderer.invoke("ilha:tamanho", largura, altura),
    assentar: diz("ilha:assentar"),
    focar: diz("ilha:focar"),
    arrastar: diz("ilha:arrastar"),
    soltar: diz("ilha:soltar"),
    menu: diz("ilha:menu"),
    vez: diz("ilha:vez"),
    ouvindo: diz("ilha:ouvindo"),
  },
  janela: { mostrar: diz("janela:mostrar") },
  ajustes: {
    ler: () => ipcRenderer.invoke("ajustes:ler"),
    mudar: (novo) => ipcRenderer.invoke("ajustes:mudar", novo),
  },
  ao(nome, fazer) {
    if (!OUVE.includes(nome)) return () => {};
    const ouvir = (_, ...args) => fazer(...args);
    ipcRenderer.on(nome, ouvir);
    return () => ipcRenderer.off(nome, ouvir);
  },
});
