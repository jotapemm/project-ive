/*
 * A casca: o programa de Windows em volta da IVE.
 *
 * Liga o Python (servidor.mjs), mostra a interface compilada (ui/dist) numa
 * janela e na ilha do topo da tela (ilha.mjs), e fica na bandeja. Ela não
 * sabe nada de planilha nem de modelo: quem trabalha é o Python, quem desenha
 * é a interface.
 *
 *   janela e ilha ──ive-app://tela/──► atender() ──► arquivo de ui/dist
 *                                          │
 *                                          └─ /api ──(crachá)──► Python em 127.0.0.1
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import {
  app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, net, protocol, session, shell, Tray,
} from "electron";
import { Ajustes } from "./ajustes.mjs";
import { destino, ESQUEMA, navegacao, ORIGEM } from "./endereco.mjs";
import { Ilha } from "./ilha.mjs";
import { Servidor } from "./servidor.mjs";

const AQUI = import.meta.dirname;
const RAIZ = dirname(AQUI);
const DIST = join(RAIZ, "ui", "dist");
/*
 * A demonstração é outro programa, com outra memória. O Python troca as pastas
 * (ive/demonstracao.py); aqui troca o que a casca guarda: nome, conversa atual e
 * ajustes. Por ser outra pasta, ela abre mesmo com a iVE de verdade aberta — sem
 * isso, o clique no atalho mostraria a de verdade, na frente do visitante.
 */
const DEMONSTRACAO = process.argv.includes("--demonstracao");
const NOME = DEMONSTRACAO ? "iVE (demonstração)" : "iVE";
const REGISTRO = join(RAIZ, DEMONSTRACAO ? "demonstracao" : "", "logs", "servidor.log");
const ICONE = join(AQUI, "icones", "rosto.ico");
const ABERTURA = `${ORIGEM}/_app/abertura`;

const WEB = {
  preload: join(AQUI, "ponte.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: false, // o corretor do Electron baixa o dicionário do Google
};

const OLHAR_TELA = 2000; // ms entre uma pergunta e outra sobre tela cheia
const LEMBRAR = 5 * 60_000; // esperando pela pessoa há tanto tempo, avisa uma vez

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

// A tela só carrega o que é dela. Nada de fora entra nem por engano.
const SO_NOSSO = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'", // o React escreve estilo no elemento
  "img-src 'self' data: blob:",
  "media-src 'self' blob:", // a fala da IVE
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

let janela = null;
let bandeja = null;
let servidor = null;
let ilha = null;
let ajustes = null;
let atalhoPronto = false;
let lembrete = null;
let saindo = false;
let perguntando = false;

/* --- o que a tela pede ------------------------------------------------ */

const json = (corpo, status = 200) => Response.json(corpo, { status });
const VOLTANDO = { detail: "A iVE está voltando. Tente de novo em instantes." };

async function atender(pedido) {
  const d = destino(pedido.url, DIST);
  if (d.tipo === "api") return repassar(pedido, d.rota);
  if (d.tipo === "casca") return daCasca(pedido.method, d.nome);
  if (d.tipo === "arquivo") return arquivo(d.caminho);
  return new Response(null, { status: 404 });
}

async function arquivo(caminho) {
  try {
    return new Response(await readFile(caminho), {
      headers: {
        "Content-Type": TIPOS[extname(caminho)] ?? "application/octet-stream",
        "Content-Security-Policy": SO_NOSSO,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/** Só estes cabeçalhos da tela seguem para o Python. */
const SEGUEM = ["accept", "content-type", "last-event-id"];

async function repassar(pedido, rota) {
  if (servidor.estado.fase !== "pronto") return json(VOLTANDO, 503);
  const headers = { "X-IVE-Cracha": servidor.cracha };
  for (const nome of SEGUEM) {
    const valor = pedido.headers.get(nome);
    if (valor !== null) headers[nome] = valor;
  }
  try {
    // net.fetch, e não o fetch do Node: aquele desiste de um pedido que
    // passa de 5 minutos sem resposta, e o modelo local chega lá.
    return await net.fetch(`http://127.0.0.1:${servidor.porta}${rota}`, {
      method: pedido.method,
      headers,
      body: pedido.body,
      duplex: "half",
      cache: "no-store",
      signal: pedido.signal,
    });
  } catch {
    return json(VOLTANDO, 503);
  }
}

const TELAS = { abertura: "abertura.html", "abertura.js": "abertura.js" };

function daCasca(metodo, nome) {
  if (metodo === "GET" && nome === "estado") return json(estado());
  if (metodo === "GET" && Object.hasOwn(TELAS, nome)) return arquivo(join(AQUI, "telas", TELAS[nome]));
  if (metodo === "POST" && nome === "tentar") {
    servidor.tentar();
    return json(estado());
  }
  if (metodo === "POST" && nome === "registro") {
    // Sem programa para .log, mostra o arquivo na pasta.
    shell.openPath(REGISTRO).then((erro) => erro && shell.showItemInFolder(REGISTRO));
    return json({});
  }
  return new Response(null, { status: 404 });
}

function estado() {
  if (!existsSync(join(DIST, "index.html")))
    return {
      fase: "falhou",
      motivo: "A interface ainda não foi montada. Na pasta ui, rode npm install e npm run build.",
    };
  return servidor.estado;
}

/* --- a janela ---------------------------------------------------------- */

function abrirJanela() {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: NOME,
    icon: ICONE,
    backgroundColor: "#050509",
    webPreferences: WEB,
  });
  // O título da página é sempre "iVE", e não pode cobrir o da demonstração.
  janela.on("page-title-updated", (e) => e.preventDefault());
  janela.loadURL(ABERTURA);

  // Com a janela na frente, a ilha se encolhe: seriam duas telas dizendo o mesmo.
  janela.on("focus", () => ilha.mandar("foco", true));
  janela.on("blur", () => ilha.mandar("foco", false));

  // Fechar esconde: quem encerra é o "Sair" da bandeja.
  janela.on("close", (e) => {
    if (saindo) return;
    e.preventDefault();
    janela.hide();
    avisarQueContinua();
  });
  // O Windows está desligando: sai sem perguntar nada.
  janela.on("session-end", () => {
    saindo = true;
    servidor.parar();
  });
  janela.webContents.on("render-process-gone", () => !saindo && janela.loadURL(ABERTURA));
}

function mostrar() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function cercar(conteudo) {
  const conferir = (e, url) => {
    const lugar = navegacao(url);
    if (lugar === "fica") return;
    e.preventDefault();
    if (lugar === "navegador") shell.openExternal(url);
  };
  conteudo.on("will-navigate", (e) => conferir(e, e.url));
  conteudo.on("will-redirect", (e) => conferir(e, e.url));
  conteudo.on("will-attach-webview", (e) => e.preventDefault());
  conteudo.setWindowOpenHandler(({ url }) => {
    if (navegacao(url) === "navegador") shell.openExternal(url);
    return { action: "deny" };
  });
  // O Electron não traz menu de botão direito, e colar com o mouse é hábito.
  conteudo.on("context-menu", (_, { isEditable, selectionText, editFlags }) => {
    const itens = [];
    if (isEditable) itens.push({ role: "cut", label: "Recortar", enabled: editFlags.canCut });
    if (isEditable || selectionText) itens.push({ role: "copy", label: "Copiar", enabled: editFlags.canCopy });
    if (isEditable) itens.push({ role: "paste", label: "Colar", enabled: editFlags.canPaste });
    if (itens.length) Menu.buildFromTemplate(itens).popup();
  });
  if (!app.isPackaged)
    conteudo.on("before-input-event", (_, tecla) => {
      if (tecla.type === "keyDown" && tecla.key === "F12") conteudo.toggleDevTools();
    });
}

/** Da tela, só o microfone. Câmera, local, notificação e o resto: não. */
function soMicrofone() {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_, permissao, responder, { requestingUrl, mediaTypes }) =>
    responder(permissao === "media" && navegacao(requestingUrl) === "fica"
      && !mediaTypes?.includes("video")));
  s.setPermissionCheckHandler((_, permissao, origem, { mediaType }) =>
    permissao === "media" && navegacao(origem) === "fica" && mediaType !== "video");
}

/* --- a bandeja --------------------------------------------------------- */

function abrirBandeja() {
  bandeja = new Tray(ICONE);
  bandeja.setToolTip(NOME);
  bandeja.on("click", mostrar);
  bandeja.on("balloon-click", mostrar);
  arrumarBandeja();
}

const menu = () => Menu.buildFromTemplate([
  { label: "Abrir a iVE", click: mostrar },
  {
    label: "Mostrar a ilha", type: "checkbox", checked: ajustes.valores.ilha,
    click: () => mudarAjustes({ ilha: !ajustes.valores.ilha }),
  },
  { type: "separator" },
  { label: "Sair", click: sair },
]);

const arrumarBandeja = () => bandeja.setContextMenu(menu());
const balao = (title, content) => bandeja.displayBalloon({ icon: ICONE, title, content });

/* --- a ilha e o atalho --------------------------------------------------- */

const lerAjustes = () => ({ ilha: ajustes.valores.ilha, atalho: ajustes.valores.atalho, atalhoPronto });

/** Pede o atalho ao Windows. Falso = outro programa já usa, ou não existe. */
function ligarAtalho(teclas) {
  try {
    return globalShortcut.register(teclas, () => (ilha.conteudo ? ilha.mandar("atalho") : mostrar()));
  } catch {
    return false; // combinação que o Electron não entende
  }
}

function mudarAjustes({ ilha: ligada, atalho }) {
  if (typeof atalho === "string" && atalho !== ajustes.valores.atalho) {
    // O velho só sai se o novo entrar: ninguém fica sem atalho por engano.
    const velho = ajustes.valores.atalho;
    if (!ligarAtalho(atalho)) return { ...lerAjustes(), atalhoPronto: false };
    if (atalhoPronto) globalShortcut.unregister(velho);
    atalhoPronto = true;
    ajustes.mudar({ atalho });
  }
  if (typeof ligada === "boolean" && ligada !== ajustes.valores.ilha) {
    ajustes.mudar({ ilha: ligada });
    if (!ligada) ilha.fechar();
    else if (servidor.estado.fase === "pronto") ilha.abrir();
  }
  arrumarBandeja();
  const agora = lerAjustes();
  for (const c of [janela?.webContents, ilha.conteudo]) c?.send("ajustes", agora);
  return agora;
}

/** Com o microfone aberto, o Esc é da IVE em qualquer programa. Só então. */
function ouvindo(sim) {
  ilha.ouvindo(sim);
  if (!sim) globalShortcut.unregister("Escape");
  else if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => ilha.mandar("cancelar"));
}

function vez(sim) {
  ilha.vez(sim);
  clearTimeout(lembrete);
  if (sim)
    lembrete = setTimeout(() => balao("A iVE está esperando você",
      "Ela parou numa pergunta e só segue com a sua resposta."), LEMBRAR);
}

function ouvirTelas() {
  // Só as nossas telas falam por aqui, e elas só carregam o que é nosso.
  const nossa = (e) => navegacao(e.senderFrame?.url ?? "") === "fica";
  const em = (canal, fazer) => ipcMain.on(canal, (e, ...args) => nossa(e) && fazer(...args));
  ipcMain.handle("ilha:tamanho", (e, l, a) => (nossa(e) ? ilha.tamanho(l, a) : null));
  em("ilha:assentar", () => ilha.assentar());
  em("ilha:focar", (sim) => ilha.focar(sim));
  em("ilha:arrastar", () => ilha.arrastar());
  em("ilha:soltar", () => ilha.soltar());
  em("ilha:menu", () => menu().popup());
  em("ilha:vez", vez);
  em("ilha:ouvindo", ouvindo);
  em("janela:mostrar", mostrar);
  ipcMain.handle("ajustes:ler", (e) => (nossa(e) ? lerAjustes() : null));
  ipcMain.handle("ajustes:mudar", (e, novo) => (nossa(e) ? mudarAjustes(novo ?? {}) : null));
}

/** Guarda em que programa a pessoa estava, ou a põe de volta nele. */
async function foco(vez) {
  try {
    return (await (await aoPython(`/foco/${vez}`, { method: "POST" })).json()).feito;
  } catch {
    return false;
  }
}

async function olharTela() {
  if (servidor.estado.fase !== "pronto" || !ilha.conteudo) return;
  try {
    ilha.telaCheia((await (await aoPython("/tela-cheia")).json()).cheia);
  } catch {
    /* ocupado agora: pergunta de novo daqui a pouco */
  }
}

/** Uma vez na vida: depois disso a pessoa já sabe onde ela fica. */
async function avisarQueContinua() {
  const marca = join(app.getPath("userData"), "avisou-da-bandeja");
  if (existsSync(marca)) return;
  balao("A iVE continua aberta",
    "Ela fica aqui na bandeja. Para encerrar, clique nela com o botão direito e escolha Sair.");
  await writeFile(marca, "").catch(() => {});
}

/* --- a saída ----------------------------------------------------------- */

const aoPython = (rota, opcoes) =>
  fetch(`http://127.0.0.1:${servidor.porta}${rota}`, {
    ...opcoes,
    headers: { "X-IVE-Cracha": servidor.cracha },
    signal: AbortSignal.timeout(3000),
  });

async function conversasAbertas() {
  if (servidor.estado.fase !== "pronto") return [];
  try {
    return await (await aoPython("/sessoes")).json();
  } catch {
    return [];
  }
}

async function sair() {
  if (saindo || perguntando) return;
  perguntando = true;
  const conversas = await conversasAbertas();
  if (conversas.some((c) => c.estado === "rodando" || c.estado === "esperando_voce")) {
    mostrar();
    const { response } = await dialog.showMessageBox(janela, {
      type: "question",
      title: "Sair da iVE",
      message: "A iVE está no meio de um trabalho.",
      detail: "Se você sair agora, ela para onde está. O que já foi escrito no rascunho continua lá.",
      buttons: ["Continuar trabalhando", "Parar e sair"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 0) {
      perguntando = false;
      return;
    }
  }
  saindo = true;
  janela?.hide();
  ilha.fechar();
  globalShortcut.unregisterAll();
  // Encerrar a conversa é o que faz a IVE soltar o Excel direito.
  await Promise.allSettled(conversas.map((c) => aoPython(`/sessoes/${c.id}`, { method: "DELETE" })));
  await servidor.parar();
  bandeja?.destroy();
  app.quit();
}

/* --- o começo ---------------------------------------------------------- */

protocol.registerSchemesAsPrivileged([
  { scheme: ESQUEMA, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
app.setAppUserModelId(DEMONSTRACAO ? "br.ipex.ive.demonstracao" : "br.ipex.ive");
if (DEMONSTRACAO) app.setPath("userData", join(app.getPath("appData"), "ive-demonstracao"));
// A janela e a ilha são o mesmo site: num processo só, a ilha quase não pesa.
app.commandLine.appendSwitch("process-per-site");
nativeTheme.themeSource = "dark";
Menu.setApplicationMenu(null);

async function comecar() {
  await mkdir(dirname(REGISTRO), { recursive: true });
  servidor = new Servidor({
    raiz: RAIZ,
    registro: REGISTRO,
    // Dito nos dois sentidos: a de verdade não vira demonstração por uma
    // variável esquecida no Windows.
    ambiente: { ...process.env, IVE_DEMONSTRACAO: DEMONSTRACAO ? "1" : "0" },
  });
  servidor.on("estado", ({ fase }) => {
    if (fase === "pronto") return ilha.abrir();
    ilha.esperar();
    if (fase === "falhou") janela?.loadURL(ABERTURA);
  });
  ajustes = new Ajustes(join(app.getPath("userData"), "ajustes.json"));
  ilha = new Ilha({ endereco: `${ORIGEM}/ilha.html`, ajustes, web: WEB, foco });
  ouvirTelas();
  protocol.handle(ESQUEMA, atender);
  soMicrofone();
  abrirBandeja();
  abrirJanela();
  atalhoPronto = ligarAtalho(ajustes.valores.atalho);
  if (!atalhoPronto)
    balao("O atalho da iVE já está em uso",
      "Outro programa usa essas teclas. Escolha outras em Ajustes, na janela da iVE.");
  setInterval(olharTela, OLHAR_TELA);
  servidor.iniciar();
}

if (!app.requestSingleInstanceLock()) {
  app.quit(); // já existe uma: ela recebe o "second-instance" e aparece
} else {
  app.on("second-instance", mostrar);
  app.on("web-contents-created", (_, conteudo) => cercar(conteudo));
  app.on("before-quit", (e) => {
    if (saindo) return;
    e.preventDefault();
    sair();
  });

  // Nada de `await app.whenReady()` solto aqui: o Electron só fica pronto
  // DEPOIS de terminar de ler este arquivo, e os dois se esperariam para sempre.
  app.whenReady().then(comecar);
}
