/*
 * A janela da ilha: sem moldura, transparente, por cima dos outros programas.
 *
 * A regra que manda em tudo aqui é NÃO ROUBAR O TECLADO. Ela nasce sem poder
 * receber foco, e aparecer, crescer ou ficar roxa nunca o pede. Só o focar(),
 * que a tela chama quando a pessoa clica para escrever, e ele devolve o teclado
 * ao programa de antes (ive/janela.py).
 *
 * A janela tem exatamente o tamanho do que está desenhado, sem sobra nem para
 * sombra: o pedaço transparente de uma janela no Windows também segura o
 * clique, e uma beirada invisível em cima do Excel seria pior que uma visível.
 */

import { BrowserWindow, screen } from "electron";
import { aVista, lugar, lugarEm, REPOUSO } from "./lugar.mjs";

const PASSO = 16; // ms entre uma posição e outra, arrastando
const VAZIO = "#00000000";

export class Ilha {
  #op;
  #janela = null;
  #largura = 0;
  #altura = 0;
  #arraste = null;
  #estado = { pronta: false, cheia: false, vez: false, ouvindo: false, focada: false };

  /**
   * `ajustes` guarda o lugar e se ela está ligada; `web` são as regras da tela;
   * `foco("guardar" | "devolver")` diz se conseguiu.
   */
  constructor({ endereco, ajustes, web, foco }) {
    this.#op = { endereco, ajustes, web, foco };
    for (const e of ["display-added", "display-removed", "display-metrics-changed"])
      screen.on(e, () => this.#arrumar());
  }

  get conteudo() {
    return this.#janela?.webContents ?? null;
  }

  get visivel() {
    return this.#janela?.isVisible() ?? false;
  }

  /** O servidor está de pé: pode mostrar. Religou: a tela recomeça do zero. */
  abrir() {
    this.#estado.pronta = true;
    if (!this.#op.ajustes.valores.ilha) return this.fechar();
    if (this.#janela) return void this.#janela.loadURL(this.#op.endereco);
    this.#janela = new BrowserWindow({
      width: 1,
      height: 1,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: VAZIO,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      type: "toolbar", // fora do Alt + Tab
      title: "IVE",
      webPreferences: this.#op.web,
    });
    this.#janela.setAlwaysOnTop(true, "screen-saver");
    // Clicou em outro programa: o teclado já é de lá, não há o que devolver.
    this.#janela.on("blur", () => this.#largar());
    this.#janela.on("closed", () => (this.#janela = null));
    this.#janela.webContents.on("render-process-gone", () => this.#janela?.loadURL(this.#op.endereco));
    // Na primeira carga o Electron esquece que a janela é transparente, e a
    // ilha aparece dentro de um retângulo escuro. Dizer de novo resolve.
    this.#janela.webContents.on("dom-ready", () => this.#janela?.setBackgroundColor(VAZIO));
    this.#janela.loadURL(this.#op.endereco);
  }

  fechar() {
    clearInterval(this.#arraste);
    this.#janela?.destroy();
    this.#janela = null;
    this.#largura = 0;
  }

  /** O servidor caiu: some até ele voltar. */
  esperar() {
    this.#mudar({ pronta: false });
  }

  mandar(canal, ...args) {
    this.conteudo?.send(canal, ...args);
  }

  tamanho(largura, altura) {
    if (!(largura >= 0 && largura < 2000 && altura >= 0 && altura < 1200)) return;
    this.#largura = largura;
    this.#altura = altura;
    this.#arrumar();
  }

  vez(sim) {
    this.#mudar({ vez: !!sim });
  }

  ouvindo(sim) {
    this.#mudar({ ouvindo: !!sim });
  }

  telaCheia(sim) {
    this.#mudar({ cheia: !!sim });
  }

  async focar(sim) {
    if (!this.#janela || this.#estado.focada === !!sim) return;
    this.#mudar({ focada: !!sim });
    if (sim) {
      await this.#op.foco("guardar");
      const j = this.#janela;
      if (!j || !this.#estado.focada) return; // desistiu enquanto isso
      j.setFocusable(true);
      j.setSkipTaskbar(true); // poder receber foco a traria para a barra de tarefas
      j.focus();
      return;
    }
    if (this.#janela.isFocused() && !(await this.#op.foco("devolver"))) this.#janela?.blur();
    this.#largar();
  }

  #largar() {
    this.#mudar({ focada: false });
    this.#janela?.setFocusable(false);
  }

  /** Segue o mouse pela tela toda. Passou para outro monitor, ela vai junto. */
  arrastar() {
    if (!this.#janela || this.#arraste) return;
    const { x, y, width, height } = this.#janela.getBounds();
    const pega = screen.getCursorScreenPoint();
    const dx = pega.x - (x + width / 2);
    // A distância até o topo dela EM REPOUSO, que é o que se guarda: embaixo
    // da tela ela cresce para cima, e o topo de agora seria outro.
    const { descida = 0 } = this.#op.ajustes.valores.lugar;
    const dy = pega.y - (descida > 0.5 ? y + height - REPOUSO : y);
    this.#arraste = setInterval(() => {
      const mouse = screen.getCursorScreenPoint();
      const monitor = screen.getDisplayNearestPoint(mouse);
      this.#op.ajustes.valores.lugar = lugarEm(monitor, mouse.x - dx, mouse.y - dy);
      this.#arrumar();
    }, PASSO);
  }

  soltar() {
    if (!this.#arraste) return;
    clearInterval(this.#arraste);
    this.#arraste = null;
    this.#op.ajustes.mudar({}); // grava onde ela ficou
  }

  #mudar(novo) {
    Object.assign(this.#estado, novo);
    this.#arrumar();
  }

  #arrumar() {
    const j = this.#janela;
    if (!j) return;
    const { pronta, cheia, vez, ouvindo, focada } = this.#estado;
    const { ilha: ligada, lugar: guardado } = this.#op.ajustes.valores;
    if (!aVista({ ligada, pronta, largura: this.#largura, cheia, vez, emUso: ouvindo || focada })) {
      if (j.isVisible()) j.hide();
      return;
    }
    const novo = lugar({
      monitores: screen.getAllDisplays(), principal: screen.getPrimaryDisplay(),
      guardado, largura: this.#largura, altura: this.#altura,
    });
    const velho = j.getBounds();
    if (["x", "y", "width", "height"].some((k) => novo[k] !== velho[k])) j.setBounds(novo);
    if (!j.isVisible()) j.showInactive();
  }
}
