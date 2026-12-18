/**
 * A tela da IVE: a barra, a conversa e a caixa.
 *
 * Este arquivo é o dono da SESSÃO: manda as mensagens, ouve os eventos e
 * guarda o que aparece na conversa. A tela de voz usa a mesma sessão, e o
 * rosto só mostra em que pé ela está (ver expressao.ts).
 */

import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import * as pessoa from "./pessoa";
import * as voz from "./voz";
import { Barra } from "./Barra";
import { Caixa } from "./Caixa";
import type { Expressao } from "./cara";
import { decidir, semEfeito } from "./cartoes";
import type { Comando } from "./comandos";
import { Direto } from "./Direto";
import { expressaoDe } from "./expressao";
import { falaDaPergunta } from "./frases";
import { subirMare } from "./mar";
import { Marca } from "./Marca";
import { modeloDaVez } from "./modelo";
import { ModoVoz } from "./ModoVoz";
import { Ondas } from "./Ondas";
import { CartaoPergunta, CartaoPlano, MODOS } from "./Plano";
import { Presenca } from "./Presenca";
import { Recepcao } from "./Recepcao";
import { Traco } from "./Traco";
import { Entrada } from "./Entrada";

const CHAVE_MODO = "ive-modo";
const CAIXA_DE_SOM = "M11 5 6 9H3v6h3l5 4zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11";

/** Quanto tempo ela fica satisfeita depois de terminar um trabalho. */
const FESTA = 4000;
/** Sem ninguém mexer por este tempo, ela cochila. */
const COCHILO = 10 * 60_000;

/** Ninguém mexe no mouse nem no teclado há dez minutos? */
function useDormindo(): boolean {
  const [dormindo, setDormindo] = useState(false);
  useEffect(() => {
    let id = 0;
    const acordar = () => {
      clearTimeout(id);
      setDormindo(false);
      id = window.setTimeout(() => setDormindo(true), COCHILO);
    };
    const sinais = ["pointermove", "pointerdown", "keydown"] as const;
    sinais.forEach((e) => window.addEventListener(e, acordar));
    acordar();
    return () => {
      clearTimeout(id);
      sinais.forEach((e) => window.removeEventListener(e, acordar));
    };
  }, []);
  return dormindo;
}

function carregarModo(): api.Modo {
  try {
    const m = localStorage.getItem(CHAVE_MODO);
    return m !== null && Object.hasOwn(MODOS, m) ? (m as api.Modo) : "automatico";
  } catch {
    return "automatico";
  }
}

/**
 * A pergunta que veio da landing, em `?q=`.
 *
 * O site institucional (site/) tem uma caixa igual a esta. Quem escreve lá
 * é trazido pra cá com o texto junto, e reencontra a frase na mesma caixa —
 * a passagem não parece troca de site, parece a conversa continuando.
 *
 * Ela NÃO é enviada sozinha. Toda execução custa tokens e pode esbarrar no
 * servidor fora do ar; quem aperta enter é a pessoa.
 *
 * O parâmetro é apagado da barra de endereço depois de lido: sem isso, um
 * F5 ressuscitaria a pergunta antiga por cima do que o usuário já estivesse
 * escrevendo.
 */
function lerPergunta(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("q");
    if (!q) return "";
    window.history.replaceState({}, "", window.location.pathname);
    return q.slice(0, 2000); // teto: ninguém cola um livro na barra de endereço
  } catch {
    return "";
  }
}

type Mensagem =
  | { tipo: "voce"; texto: string }
  | { tipo: "ive"; texto: string; meta: api.ResultadoTurno }
  | { tipo: "direto"; dados: unknown }
  | { tipo: "erro"; texto: string }
  | { tipo: "aviso"; texto: string }
  // O plano ganha `pergunta` quando espera aprovação, e `decisao` depois.
  | { tipo: "plano"; plano: api.Plano; pergunta?: api.Pergunta; decisao?: string }
  | { tipo: "pergunta"; pergunta: api.Pergunta; decisao?: string };

/** Recusas que falam de UM arquivo: nome ruim, grande demais, tipo errado. */
const DO_ARQUIVO = [400, 413, 415];

const SESSAO_PERDIDA =
  "A IVE reiniciou e esqueceu a conversa anterior (e os anexos dela). Sigo numa conversa nova.";

/** O texto que fica no cartão depois de respondido. */
function textoDaDecisao(aprovado: boolean, modo?: api.Modo, motivo?: string): string {
  if (!aprovado) return motivo ? `Recusado: ${motivo}` : "Recusado.";
  if (modo === "automatico") return "Aprovado — a IVE segue sozinha e para se sair do plano.";
  if (modo === "passo_a_passo") return "Aprovado passo a passo — cada passo pede um sim.";
  return "Aprovado.";
}

/** "Novo" no meio do caminho: o que estava em andamento para, sem erro na tela. */
class Desistiu extends Error {}

export default function App() {
  const [saude, setSaude] = useState<api.Saude | null>(null);
  const [erroInicial, setErroInicial] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [rodando, setRodando] = useState(false);
  const [escolhido, setEscolhido] = useState<api.Modelo | null>(null);
  const modelo = modeloDaVez(saude, escolhido);
  const [modo, setModo] = useState(carregarModo);
  const [nome, setNome] = useState(pessoa.carregar);
  // O que a IVE está fazendo agora: aparece dentro do balão em andamento.
  const [trilha, setTrilha] = useState<string[]>([]);
  // Nomes dos arquivos anexados que ainda vão junto da próxima mensagem.
  const [anexos, setAnexos] = useState<string[]>([]);
  const [anexando, setAnexando] = useState(false);
  // Os caminhos de TUDO que já foi anexado nesta conversa, enviado ou não.
  const [daConversa, setDaConversa] = useState<string[]>([]);

  /*
   * A sessão em refs, e não em state: nada na tela depende do id, e os
   * eventos chegam por um callback que precisa ler o valor ATUAL — um
   * state lido ali dentro seria o valor de quando o callback nasceu.
   */
  const sessao = useRef<string | null>(null);
  const proximo = useRef(0); // o próximo número de evento que falta ver
  const fecharFluxo = useRef<(() => void) | null>(null);
  // Sobe a cada conversa encerrada: é como um envio de pasta em andamento
  // descobre que a conversa dele acabou.
  const conversa = useRef(0);

  const [vozPref, setVozPref] = useState(voz.carregar);
  const vozAtual = useRef(vozPref);
  vozAtual.current = vozPref;
  const [modoVoz, setModoVoz] = useState(false);
  const naVoz = useRef(modoVoz);
  naVoz.current = modoVoz;

  // O que a cara da IVE precisa saber e a conversa não conta.
  const dormindo = useDormindo();
  const [falando, setFalando] = useState(false);
  const [ferramenta, setFerramenta] = useState(false);
  const [fechou, setFechou] = useState(false);
  const trabalhou = useRef(false); // usou alguma ferramenta neste turno
  useEffect(() => {
    if (!fechou) return;
    const id = setTimeout(() => setFechou(false), FESTA);
    return () => clearTimeout(id);
  }, [fechou]);

  // O texto com que a caixa nasce: a pergunta da landing (a função já limpa a
  // URL ao ler) ou o que estava escrito antes de ir para a voz.
  const [rascunho, setRascunho] = useState(lerPergunta);

  // Não deixa fala órfã tocando se a tela sair.
  useEffect(() => () => voz.calar(), []);

  function trocarVoz(p: voz.Preferencias) {
    setVozPref(p);
    voz.guardar(p);
  }

  // Sobe a cada fala: a que foi interrompida não apaga o "falando" da nova.
  const fala = useRef(0);
  async function falar(texto: string) {
    const minha = ++fala.current;
    await voz.falar(texto, vozAtual.current, () => fala.current === minha && setFalando(true));
    if (fala.current === minha) setFalando(false);
  }
  function calar() {
    fala.current += 1;
    voz.calar();
    setFalando(false);
  }

  const buscarSaude = () => api.saude().then(setSaude);

  useEffect(() => {
    subirMare(); // a onda da chegada, junto com o conteúdo que sobe
    buscarSaude().catch((e) => setErroInicial(e.message));
  }, []);

  const adicionar = (m: Mensagem) => setMensagens((lista) => [...lista, m]);

  /* --- sessão ------------------------------------------------------- */

  /** A sessão nasce no primeiro envio, com o modelo escolhido na hora. */
  async function garantirSessao(): Promise<string> {
    if (sessao.current) return sessao.current;
    const daqui = conversa.current;
    const { id } = await api.criarSessao(modelo);
    if (conversa.current !== daqui) {
      api.encerrarSessao(id).catch(() => {}); // nasceu para uma conversa que já acabou
      throw new Desistiu();
    }
    sessao.current = id;
    proximo.current = 0;
    // Estava "não pronto" e respondeu: o aviso na caixa ficou velho.
    if (!modelo?.pronto) buscarSaude().catch(() => {});
    return id;
  }

  /** Esquece a sessão só aqui na tela, sem falar com o servidor. */
  function esquecerSessao() {
    fecharFluxo.current?.();
    fecharFluxo.current = null;
    sessao.current = null;
    proximo.current = 0;
    setAnexos([]); // os arquivos ficaram na sessão que se foi
    setDaConversa([]);
    setMensagens(semEfeito);
  }

  /** Fecha a conversa no servidor. A próxima mensagem abre outra. */
  function encerrarSessao() {
    conversa.current += 1;
    if (sessao.current) api.encerrarSessao(sessao.current).catch(() => {});
    esquecerSessao();
    descansar();
  }

  /** O turno acabou, por bem ou por mal. */
  function descansar() {
    setRodando(false);
    setFerramenta(false);
    setTrilha([]);
  }

  // Saiu da tela: não deixa sessão aberta à toa no servidor.
  useEffect(() => () => encerrarSessao(), []);

  // Fechou a aba ou recarregou: nessa hora o React não desmonta nada, e
  // a sessão ficaria viva no servidor — num turno automático, escrevendo
  // no rascunho sem ninguém para apertar PARAR.
  useEffect(() => {
    const sair = () => {
      if (sessao.current) api.encerrarSessao(sessao.current).catch(() => {});
    };
    window.addEventListener("pagehide", sair);
    return () => window.removeEventListener("pagehide", sair);
  }, []);

  /**
   * Faz algo na sessão. Se o servidor a esqueceu — ele reiniciou, e o
   * --reload faz isso a cada arquivo salvo —, avisa e tenta UMA vez numa
   * conversa nova, em vez de travar em "sessão não existe" até o Limpar.
   *
   * Se a pessoa apertou "Novo" nesse meio-tempo, lança Desistiu: um 404 aí é
   * a conversa que ELA fechou, e não o servidor que reiniciou.
   */
  async function naSessao<T>(fazer: (id: string) => Promise<T>): Promise<[string, T]> {
    const daqui = conversa.current;
    const conferir = () => {
      if (conversa.current !== daqui) throw new Desistiu();
    };
    const id = await garantirSessao();
    try {
      const feito = await fazer(id);
      conferir();
      return [id, feito];
    } catch (e) {
      conferir();
      if (!(e instanceof api.ErroDoServidor && e.status === 404)) throw e;
      esquecerSessao();
      adicionar({ tipo: "aviso", texto: SESSAO_PERDIDA });
      const nova = await garantirSessao();
      const feito = await fazer(nova);
      conferir();
      return [nova, feito];
    }
  }

  function aoEvento(e: api.Evento) {
    proximo.current = e.n + 1;
    switch (e.tipo) {
      case "estado":
        if (e.estado === "pronta" || e.estado === "encerrada") descansar();
        break;
      case "trilha":
        // O plano já chega como cartão: repetir em código só assusta.
        if (!e.texto.includes("propor_plano(")) setTrilha((t) => [...t, e.texto]);
        break;
      case "ferramenta":
        setFerramenta(e.fase === "comecou");
        trabalhou.current = true;
        break;
      case "plano":
        adicionar({ tipo: "plano", plano: e.plano });
        break;
      case "pergunta": {
        const p = e.pergunta;
        if (p.categoria === "plano") {
          // A pergunta do plano vira os botões do cartão que já chegou.
          setMensagens((lista) => {
            // o último cartão de plano que ainda não tem pergunta
            const i = lista
              .map((m) => m.tipo === "plano" && !m.pergunta)
              .lastIndexOf(true);
            if (i < 0) return [...lista, { tipo: "plano", plano: p.plano!, pergunta: p }];
            return lista.map((m, j) => (j === i ? { ...m, pergunta: p } as Mensagem : m));
          });
        } else {
          adicionar({ tipo: "pergunta", pergunta: p });
        }
        // Na voz a pessoa pode nem estar olhando: ela avisa que parou.
        if (naVoz.current) falar(falaDaPergunta(p.categoria, p.plano?.entendimento));
        break;
      }
      case "pergunta_respondida":
        // Quem respondeu pode ter sido o PARAR, e não um clique: o cartão
        // precisa sair do "esperando" do mesmo jeito.
        setMensagens((lista) =>
          decidir(lista, e.id, e.aprovado ? "Aprovado." : "Recusado.", false),
        );
        break;
      case "resposta":
        adicionar({ tipo: "ive", texto: e.resultado.resposta, meta: e.resultado });
        if (trabalhou.current && e.resultado.status === "ok") setFechou(true);
        if (vozAtual.current.auto || naVoz.current) falar(e.resultado.resposta);
        break;
      case "erro":
        adicionar({ tipo: "erro", texto: e.texto });
        break;
    }
  }

  function ouvir(id: string) {
    fecharFluxo.current?.();
    fecharFluxo.current = api.ouvirSessao(id, proximo.current, aoEvento, () => {
      // Encerra lá também: se ela ainda estiver viva, seguiria escrevendo
      // sem ninguém com o botão de parar na mão.
      encerrarSessao();
      adicionar({ tipo: "erro", texto: "Perdi a conexão com a IVE. Comece uma conversa nova." });
    });
  }

  async function enviar(texto: string) {
    if (!texto.trim() || rodando) return;
    adicionar({ tipo: "voce", texto });
    setRodando(true);
    setFechou(false);
    trabalhou.current = false;
    setTrilha([]);
    setRascunho(""); // já foi: não pode voltar para a caixa depois da voz
    try {
      const [id] = await naSessao((id) => api.mandarMensagem(id, texto));
      setAnexos([]); // foram junto com esta mensagem
      ouvir(id);
    } catch (e) {
      if (e instanceof Desistiu) return;
      adicionar({ tipo: "erro", texto: (e as Error).message });
      setRodando(false);
    }
  }

  /**
   * Escolher arquivo já abre a sessão, se ainda não houver uma. Devolve
   * quantos chegaram.
   */
  async function anexarArquivos(arquivos: File[]): Promise<number> {
    let foram = 0;
    setAnexando(true);
    for (const arquivo of arquivos) {
      try {
        const [, { caminho }] = await naSessao((id) => api.anexar(id, arquivo));
        foram += 1;
        setDaConversa((l) => (l.includes(caminho) ? l : [...l, caminho]));
        // O servidor limpa o nome; a etiqueta mostra o que ficou de fato.
        const nome = caminho.split("/").pop() ?? arquivo.name;
        setAnexos((l) => (l.includes(nome) ? l : [...l, nome]));
      } catch (e) {
        // "Novo" no meio de uma pasta: o resto não vai para a conversa nova.
        if (e instanceof Desistiu) {
          foram = 0;
          break;
        }
        const doArquivo = e instanceof api.ErroDoServidor && DO_ARQUIVO.includes(e.status);
        const { message } = e as Error;
        adicionar({ tipo: "erro", texto: doArquivo ? `${arquivo.name}: ${message}` : message });
        // Problema da IVE, e não do arquivo: os próximos dariam no mesmo.
        if (!doArquivo) break;
      }
    }
    setAnexando(false);
    return foram;
  }

  /** Comando de barra. Os de ferramenta rodam direto, sem modelo no meio. */
  async function comando(c: Comando, argumento: string) {
    if (c.nome === "novo") return limpar();
    if (c.nome === "voz") return setModoVoz(true);
    adicionar({ tipo: "voce", texto: `/${c.nome} ${argumento}`.trim() });
    const daqui = conversa.current;
    // Leitura demorada e "Novo" no meio: o resultado não cai na conversa nova.
    const mostrar = (m: Mensagem) => conversa.current === daqui && adicionar(m);
    try {
      const dados = await api.chamarFerramenta(
        c.ferramenta!,
        argumento ? { caminho: argumento } : {},
      );
      mostrar({ tipo: "direto", dados });
    } catch (e) {
      mostrar({ tipo: "erro", texto: (e as Error).message });
    }
  }

  function limpar() {
    calar();
    encerrarSessao();
    setMensagens([]);
  }

  /** Devolve se a resposta chegou: se não chegou, o cartão mostra os botões de novo. */
  async function responder(
    perguntaId: number,
    aprovado: boolean,
    modo?: api.Modo,
    motivo?: string,
  ): Promise<boolean> {
    if (!sessao.current) return true; // o cartão já foi fechado junto com ela
    try {
      await api.responder(sessao.current, perguntaId, aprovado, modo, motivo);
      setMensagens((lista) =>
        decidir(lista, perguntaId, textoDaDecisao(aprovado, modo, motivo), true),
      );
      return true;
    } catch (e) {
      if (e instanceof api.ErroDoServidor && e.status === 404) {
        // O servidor reiniciou: a pergunta morreu junto. Botão de novo não adianta.
        esquecerSessao();
        descansar();
        adicionar({ tipo: "aviso", texto: SESSAO_PERDIDA });
        return true;
      }
      adicionar({ tipo: "erro", texto: (e as Error).message });
      return false;
    }
  }

  function parar() {
    if (!sessao.current) return;
    api.pararSessao(sessao.current).catch((e) =>
      adicionar({ tipo: "erro", texto: (e as Error).message }),
    );
  }

  function trocarModelo(m: api.Modelo) {
    if (m.motor === modelo?.motor && m.modelo === modelo.modelo) return;
    setEscolhido(m);
    // A memória da conversa mora na sessão, e a sessão tem um modelo só.
    if (sessao.current) {
      const perdidos = anexos.length > 0 ? " Os anexos ficaram na anterior." : "";
      encerrarSessao();
      adicionar({
        tipo: "aviso",
        texto: `Agora com ${m.modelo}. A próxima mensagem começa uma conversa nova.${perdidos}`,
      });
    }
  }

  function trocarModo(m: api.Modo) {
    setModo(m);
    try {
      localStorage.setItem(CHAVE_MODO, m);
    } catch {
      /* modo privado: vale só até fechar a aba */
    }
    // Um plano já aprovado muda de modo na hora: a caixa diz o que está
    // valendo, e não o que vai valer no próximo.
    if (sessao.current)
      api.trocarModo(sessao.current, m).catch((e) => {
        if (e instanceof api.ErroDoServidor && e.status === 404) return; // o plano se foi junto
        adicionar({
          tipo: "erro",
          texto: "Não consegui mudar o modo do plano em andamento. Se precisar, use o Parar.",
        });
      });
  }

  const trocarNome = (n: string) => setNome(pessoa.guardar(n));

  /*
   * O portao.
   *
   * Sem nome nao ha IVE: a entrada vem ANTES de tudo, inclusive do modo de
   * voz e da tela de erro. Montar a conversa atras dela gastaria pedidos ao
   * servidor para uma tela que ninguem esta vendo.
   *
   * Quando a conta iPEX existir, a condicao deixa de ser "tem nome" e passa
   * a ser "tem sessao"; o resto deste arquivo nao muda.
   */
  if (!nome) return <Entrada aoEntrar={trocarNome} />;

  const ultima = mensagens.at(-1);
  // Com um cartão aberto quem está devendo resposta é a pessoa, não a IVE.
  const pendente = mensagens
    .filter((m) => m.tipo === "plano" || m.tipo === "pergunta")
    .filter((m) => m.pergunta && !m.decisao)
    .at(-1);
  const momento = {
    pergunta: pendente?.pergunta?.categoria ?? null,
    problema: ultima?.tipo === "erro",
    fechou, falando, rodando, ferramenta, dormindo,
  };
  const local = modelo?.motor === "local";

  if (modoVoz) {
    // Só o que aconteceu desde a última fala da pessoa.
    const turno = mensagens.slice(Math.max(0, mensagens.map((m) => m.tipo).lastIndexOf("voce")));
    const ultimo = (tipo: "voce" | "ive" | "erro") =>
      turno.filter((m) => m.tipo === tipo).map((m) => (m as { texto: string }).texto).at(-1);
    return (
      <ModoVoz
        momento={momento}
        local={local}
        dito={ultimo("voce")}
        resposta={ultimo("ive")}
        erro={erroInicial ?? ultimo("erro")}
        cartao={pendente && (
          <Balao key={pendente.pergunta!.id} m={pendente} modo={modo} aoFalar={falar} aoResponder={responder} />
        )}
        aoDizer={enviar}
        aoCalar={calar}
        aoParar={parar}
        aoSair={() => {
          calar();
          setModoVoz(false);
        }}
      />
    );
  }

  return (
    <>
      {/* Só na chegada. Com a conversa aberta, a tela é de trabalho. */}
      <Ondas ativa={!erroInicial && mensagens.length === 0} />
      {erroInicial ? (
        <TelaDeErro mensagem={erroInicial} />
      ) : (
        <div className="janela">
          <Barra
            saude={saude}
            nome={nome}
            atual={mensagens.find((m) => m.tipo === "voce")?.texto}
            vozPref={vozPref}
            aoTrocarNome={trocarNome}
            aoLimpar={limpar}
            aoTrocarVoz={trocarVoz}
            aoFalar={falar}
          />
          <Principal
            mensagens={mensagens}
            expressao={expressaoDe(momento)}
            trabalhando={rodando && !pendente}
            pergunta={pendente?.pergunta?.id ?? null}
            local={local}
            trilha={trilha}
            modo={modo}
            nome={nome}
            aoResponder={responder}
            aoFalar={falar}
            caixa={
              <Caixa
                modelos={saude?.modelos ?? []}
                modelo={modelo}
                modo={modo}
                rodando={rodando}
                anexando={anexando}
                anexos={anexos}
                daConversa={daConversa}
                aoAbrirModelos={() => buscarSaude().catch(() => {})}
                aoTrocarModelo={trocarModelo}
                aoTrocarModo={trocarModo}
                aoEnviar={enviar}
                aoComando={comando}
                aoAnexar={anexarArquivos}
                aoParar={parar}
                aoEntrarNaVoz={(texto) => {
                  setRascunho(texto);
                  setModoVoz(true);
                }}
                inicial={rascunho}
              />
            }
          />
        </div>
      )}
    </>
  );
}

/* --- área principal -------------------------------------------------- */

type AoResponder = (
  perguntaId: number,
  aprovado: boolean,
  modo?: api.Modo,
  motivo?: string,
) => Promise<boolean>;

function Principal({
  mensagens,
  expressao,
  trabalhando,
  pergunta,
  local,
  trilha,
  modo,
  nome,
  aoResponder,
  aoFalar,
  caixa,
}: {
  mensagens: Mensagem[];
  expressao: Expressao;
  trabalhando: boolean;
  /** O id da pergunta que espera resposta, se houver uma. */
  pergunta: number | null;
  local: boolean;
  trilha: string[];
  modo: api.Modo;
  nome: string;
  aoResponder: AoResponder;
  aoFalar: (t: string) => void;
  caixa: React.ReactNode;
}) {
  const vazio = mensagens.length === 0;
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cartao = fim.current?.parentElement?.querySelector<HTMLElement>(".cartao.espera");
    if (!cartao) {
      fim.current?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    // Cabendo, os botões ficam à vista. Não cabendo, começa do começo: quem
    // visse só os botões aprovaria sem ler.
    const tela = cartao.closest(".conversa")!.clientHeight;
    cartao.scrollIntoView({ behavior: "smooth", block: cartao.offsetHeight < tela - 48 ? "end" : "start" });
  }, [mensagens.length, trilha.length, pergunta]);

  /*
   * A caixa fica no MESMO lugar da árvore com e sem conversa. Se ela morasse
   * dentro de cada ramo, a primeira mensagem (ou um aviso de anexo) a
   * remontaria, e o que a pessoa estava escrevendo sumiria.
   */
  return (
    <main className={`principal ${vazio ? "hero" : ""}`}>
      {vazio ? (
        <Recepcao nome={nome} expressao={expressao} />
      ) : (
        <div className="conversa"><div className="mensagens">
          {mensagens.map((m, i) => (
            <Balao key={i} m={m} modo={modo} aoFalar={aoFalar} aoResponder={aoResponder} />
          ))}
          {trilha.length > 0 && (
            // Ao vivo, linha por linha, até a resposta chegar.
            <ul className="trilha" aria-label="O que a IVE está fazendo">
              {trilha.map((linha, i) => (
                <li key={i} title={linha.trim()}>{linha.trim()}</li>
              ))}
            </ul>
          )}
          <div ref={fim} />
        </div></div>
      )}
      <div className="ancora sobe">
        {!vazio && <Presenca expressao={expressao} trabalhando={trabalhando} local={local} />}
        {caixa}
      </div>
    </main>
  );
}

function Balao({
  m,
  modo,
  aoFalar,
  aoResponder,
}: {
  m: Mensagem;
  modo: api.Modo;
  aoFalar: (t: string) => void;
  aoResponder: AoResponder;
}) {
  if (m.tipo === "voce")
    return <div className="balao voce">{m.texto}</div>;

  if (m.tipo === "erro")
    return <div className="balao situacao problema" role="alert">{m.texto}</div>;

  if (m.tipo === "aviso")
    return <div className="balao aviso">{m.texto}</div>;

  if (m.tipo === "plano") {
    const p = m.pergunta;
    return (
      <CartaoPlano
        plano={m.plano}
        pergunta={p}
        decisao={m.decisao}
        modo={modo}
        aoResponder={(aprovado, modo, motivo) =>
          p ? aoResponder(p.id, aprovado, modo, motivo) : Promise.resolve(false)
        }
      />
    );
  }

  if (m.tipo === "pergunta")
    return (
      <CartaoPergunta
        pergunta={m.pergunta}
        decisao={m.decisao}
        aoResponder={(aprovado) => aoResponder(m.pergunta.id, aprovado)}
      />
    );

  if (m.tipo === "direto") return <Direto dados={m.dados} />;

  return (
    <div className="balao ive">
      <div className="texto">{m.texto}</div>
      <div className="rodape-balao">
        <span className="etiqueta">
          {m.meta.motor} · {m.meta.status} · {m.meta.passos} chamada(s) ·{" "}
          {m.meta.tokens_in}↑ {m.meta.tokens_out}↓
          {m.meta.cache_leitura > 0 && ` · ${m.meta.cache_leitura} do cache`}
        </span>
        {m.texto.trim() && (
          <button
            className="ouvir"
            onClick={() => aoFalar(m.texto)}
            title="Ouvir esta resposta"
            aria-label="Ouvir esta resposta"
          >
            <Traco d={CAIXA_DE_SOM} tamanho={15} />
          </button>
        )}
      </div>
    </div>
  );
}

/* --- servidor fora do ar --------------------------------------------- */

function TelaDeErro({ mensagem }: { mensagem: string }) {
  return (
    <div className="erro-inicial">
      <Marca altura={40} />
      <p>A IVE não respondeu. Ligue o servidor dela e recarregue a página.</p>
      <pre>
        cd C:\Users\UP\OneDrive\Desktop\.IVE\project-ive{"\n"}
        .\.venv\Scripts\Activate.ps1{"\n"}
        uvicorn ive.servidor:app --host 127.0.0.1 --port 8010 --reload
      </pre>
      <p className="etiqueta">{mensagem}</p>
    </div>
  );
}
