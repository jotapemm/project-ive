/*
 * A janela da ilha: sem moldura, transparente, por cima dos outros programas.
 *
 * A regra que manda em tudo aqui é NÃO ROUBAR O TECLADO. Ela nasce sem poder
 * receber foco, e aparecer, crescer ou ficar roxa nunca o pede. Só o focar(),
 * que a tela chama quando a pessoa clica para escrever, e ele devolve o teclado
 * ao programa de antes (ive/janela.py).
 *
 * A janela é maior que a ilha e fica parada, para ela crescer e encolher com
 * animação sem tremer. Mas o pedaço transparente de uma janela no Windows
 * também segura o clique, e uma faixa invisível em cima do Excel seria pior que
 * uma visível: por isso o setShape recorta a janela no contorno do desenho.
 */

import { BrowserWindow, screen } from "electron";
import { aVista, juntar, lugarEm, palco, REPOUSO } from "./lugar.mjs";

const PASSO = 16; // ms entre uma posição e outra, arrastando
const VAZIO = "#00000000";
const LADOS = ["x", "y", "width", "height"];

export class Ilha {
  #op;
  #janela = null;
  #largura = 0;
  #altura = 0;
  #desenho = null; // onde ela está dentro da janela
  #recorte = null; // o pedaço da janela que existe para o mouse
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
      title: "iVE",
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
    this.#desenho = this.#recorte = null;
  }

  /** O servidor caiu: some até ele voltar. */
  esperar() {
    this.#mudar({ pronta: false });
  }

  mandar(canal, ...args) {
    this.conteudo?.send(canal, ...args);
  }

  /**
   * A tela vai passar a este tamanho. Devolve onde ela cai dentro da janela,
   * para a animação saber aonde ir. Até o assentar(), o recorte tem o tamanho
   * velho e o novo juntos.
   */
  tamanho(largura, altura) {
    if (!(largura >= 0 && largura < 2000 && altura >= 0 && altura < 1200)) return null;
    this.#largura = largura;
    this.#altura = altura;
    this.#arrumar({ animando: true });
    return this.#desenho && { x: this.#desenho.x, y: this.#desenho.y };
  }

  /** A animação acabou: sobra só o que ficou à vista. */
  assentar() {
    if (this.#desenho) this.#recortar(this.#desenho);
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
    if (!this.#desenho) return;
    const palcoAgora = this.#janela.getBounds(), { width, height } = this.#desenho;
    const x = palcoAgora.x + this.#desenho.x, y = palcoAgora.y + this.#desenho.y;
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

  #recortar(r) {
    if (this.#recorte && LADOS.every((k) => r[k] === this.#recorte[k])) return;
    this.#recorte = r;
    this.#janela?.setShape([r]);
  }

  #arrumar({ animando = false } = {}) {
    const j = this.#janela;
    if (!j || !this.#largura) return j?.hide();
    const { pronta, cheia, vez, ouvindo, focada } = this.#estado;
    const { ilha: ligada, lugar: guardado } = this.#op.ajustes.valores;
    const { janela, desenho } = palco({
      monitores: screen.getAllDisplays(), principal: screen.getPrimaryDisplay(),
      guardado, largura: this.#largura, altura: this.#altura,
    });
    const velho = j.getBounds(), antes = this.#desenho;
    if (LADOS.some((k) => janela[k] !== velho[k])) j.setBounds(janela);
    this.#desenho = desenho;
    this.#recortar(antes && animando ? juntar(antes, desenho) : desenho);
    // Aberta e perto da borda, ela encosta, e o desenho anda dentro da janela.
    if (!animando && (antes?.x !== desenho.x || antes?.y !== desenho.y))
      this.mandar("lugar", { x: desenho.x, y: desenho.y });

    const mostrar = aVista({ ligada, pronta, largura: this.#largura, cheia, vez, emUso: ouvindo || focada });
    if (mostrar === j.isVisible()) return;
    if (mostrar) j.showInactive();
    else j.hide();
  }
}
