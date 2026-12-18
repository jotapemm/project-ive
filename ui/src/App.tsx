/**
 * A tela do IVE.
 *
 * Barra lateral + área de conversa, seguindo o desenho do Figma.
 *
 * A barra mostra só o que é caminho: os três itens do menu, as conversas
 * e o rodapé. O cardápio de ferramentas e os botões de ação direta
 * moravam aqui e saíram — era tripa do motor exposta como decoração,
 * ocupando a barra inteira sem ninguém usar.
 *
 * Parte ainda é casca: Projetar, Desenvolver e Conversas não têm nada
 * atrás. Os dois primeiros ficaram CLICÁVEIS
 * de propósito — desabilitado não recebe :hover, e sem hover não há
 * animação nenhuma pra ver. O `title` é quem avisa que ainda não fazem
 * nada.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import * as pessoa from "./pessoa";
import * as tema from "./tema";
import * as voz from "./voz";
import { Caixa } from "./Caixa";
import { decidir, semEfeito } from "./cartoes";
import type { Comando } from "./comandos";
import { Direto } from "./Direto";
import { amostra } from "./frases";
import { subirMare } from "./mar";
import { Marca } from "./Marca";
import { modeloDaVez } from "./modelo";
import { ModoVoz } from "./ModoVoz";
import { Ondas } from "./Ondas";
import { CartaoPergunta, CartaoPlano, MODOS } from "./Plano";
import { Recepcao } from "./Recepcao";
import { Entrada } from "./Entrada";

const CHAVE_MODO = "ive-modo";
const CHAVE_CONVERSA = "ive-so-conversa";

function carregarConversa(): boolean {
  try {
    return localStorage.getItem(CHAVE_CONVERSA) === "1";
  } catch {
    return false;
  }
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
  const [soConversa, setSoConversa] = useState(carregarConversa);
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

  // O texto com que a caixa nasce: a pergunta da landing (a função já limpa a
  // URL ao ler) ou o que estava escrito antes de ir para a voz.
  const [rascunho, setRascunho] = useState(lerPergunta);

  // Não deixa fala órfã tocando se a tela sair.
  useEffect(() => () => voz.calar(), []);

  function trocarVoz(p: voz.Preferencias) {
    setVozPref(p);
    voz.guardar(p);
  }

  const falar = (texto: string) => voz.falar(texto, vozPref);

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
    setRodando(false);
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
        if (e.estado === "pronta" || e.estado === "encerrada") {
          setRodando(false);
          setTrilha([]);
        }
        break;
      case "trilha":
        // O plano já chega como cartão: repetir em código só assusta.
        if (!e.texto.includes("propor_plano(")) setTrilha((t) => [...t, e.texto]);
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
        if (vozAtual.current.auto) voz.falar(e.resultado.resposta, vozAtual.current);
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
    setTrilha([]);
    setRascunho(""); // já foi: não pode voltar para a caixa depois da voz
    try {
      const [id] = await naSessao((id) => api.mandarMensagem(id, texto, soConversa));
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
    voz.calar();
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
        setRodando(false);
        setTrilha([]);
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

  function trocarConversa(ligado: boolean) {
    setSoConversa(ligado);
    try {
      localStorage.setItem(CHAVE_CONVERSA, ligado ? "1" : "0");
    } catch {
      /* modo privado: vale só até fechar a aba */
    }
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

  if (modoVoz) {
    return (
      <ModoVoz
        modelo={modelo}
        aoFalar={falar}
        aoSair={() => {
          voz.calar();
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
            aoTrocarNome={trocarNome}
            aoLimpar={limpar}
            vozPref={vozPref}
            aoTrocarVoz={trocarVoz}
          />
          <Principal
            mensagens={mensagens}
            rodando={rodando}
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
                soConversa={soConversa}
                aoTrocarConversa={trocarConversa}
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

/* --- barra lateral --------------------------------------------------- */

function Barra({
  saude,
  nome,
  aoTrocarNome,
  aoLimpar,
  vozPref,
  aoTrocarVoz,
}: {
  vozPref: voz.Preferencias;
  aoTrocarVoz: (p: voz.Preferencias) => void;
  saude: api.Saude | null;
  nome: string;
  aoTrocarNome: (n: string) => void;
  aoLimpar: () => void;
}) {
  const [recolhida, setRecolhida] = useState(false);

  /*
   * A cascata é uma animação CSS, e animação CSS só toca quando o elemento
   * entra na tela. Trocar `key` remonta o bloco e faz ela tocar de novo —
   * é o jeito mais direto de "reproduzir" sem bibliotecar nada.
   */
  const [geracao, setGeracao] = useState(0);

  function alternar() {
    const vaiExpandir = recolhida;
    setRecolhida(!recolhida);
    if (vaiExpandir) setGeracao((g) => g + 1);
  }

  return (
    <aside className={`barra ${recolhida ? "recolhida" : ""}`}>
      <button
        className="hamburguer"
        onClick={alternar}
        aria-label={recolhida ? "Expandir a barra" : "Recolher a barra"}
      >
        ≡
      </button>

      <nav className="nav cascata" key={geracao}>
        <ItemNav passo={0} arte="mais" rotulo="Novo" aoClicar={aoLimpar} />
        <ItemNav passo={1} arte="pingo" rotulo="Projetar" semDestino />
        <ItemNav passo={2} arte="codigo" rotulo="Desenvolver" semDestino />
      </nav>

      <div className="rolagem cascata" key={`r${geracao}`}>
        <h2 className="secao">Conversas</h2>
        <p className="vazio">
          Nada por aqui — o IVE ainda não guarda conversa entre execuções.
        </p>
      </div>

      <footer className="rodape-barra">
        <Personalizar
          saude={saude}
          pref={vozPref}
          aoTrocarVoz={aoTrocarVoz}
        />
        <Pessoa nome={nome} aoTrocar={aoTrocarNome} />
      </footer>
    </aside>
  );
}

/** Quem está usando. Clicar troca o nome ali mesmo: Enter guarda, Esc desiste. */
function Pessoa({ nome, aoTrocar }: { nome: string; aoTrocar: (n: string) => void }) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const avatar = (
    <span className="avatar" aria-hidden>
      {(nome[0] ?? "").toUpperCase()}
    </span>
  );

  if (rascunho === null)
    return (
      <button className="usuario" onClick={() => setRascunho(nome)} title="Trocar o nome">
        {avatar}
        <span>{nome || "Como te chamo?"}</span>
      </button>
    );

  return (
    <form
      className="usuario"
      onSubmit={(e) => {
        e.preventDefault();
        if (rascunho.trim()) aoTrocar(rascunho);
        setRascunho(null);
      }}
    >
      {avatar}
      <input
        autoFocus
        value={rascunho}
        onChange={(e) => setRascunho(e.target.value)}
        onBlur={() => setRascunho(null)}
        onKeyDown={(e) => e.key === "Escape" && setRascunho(null)}
        aria-label="Seu nome"
        maxLength={40}
      />
    </form>
  );
}

/*
 * O ícone de cada item é um desenho, não um caractere solto: cada um tem
 * animação própria no hover, e animação precisa de peça pra mexer.
 *
 *   mais      vem pra frente e dá uma volta inteira
 *   pingo     o quadrado da marca some e vira um círculo de pontinhos
 *   codigo    o </> se apaga e se redigita, caractere por caractere
 *
 * Quem anima é o CSS. Aqui só existe a marcação que dá a ele o que mexer.
 */
type Arte = "mais" | "pingo" | "codigo";

const PONTOS = 22;
const RAIO = 8; // px — o tamanho da esferinha já aberta

/*
 * Ângulo áureo. Girar este tanto a cada ponto, com o raio crescendo em
 * raiz quadrada, espalha os pontos SEM alinhar em raios nem em anéis: é a
 * mesma matemática das sementes de girassol. Um ângulo redondo (45°, 60°)
 * empilharia tudo em braços de estrela; a raiz quadrada é o que mantém a
 * densidade igual do centro pra borda, em vez de amontoar no meio.
 */
const AUREO = 137.508;

function Icone({ arte }: { arte: Arte }) {
  if (arte === "pingo")
    return (
      <span className="icone icone-pingo" aria-hidden>
        <span className="glifo" />
        {/* Cada ponto carrega só o que é DELE: ângulo, raio, vez na fila
            e brilho. Tempo, curva e tamanho são iguais pra todos e moram
            no CSS. Os de dentro são mais claros que os de fora — é o que
            faz um punhado de pontos chapados parecer uma bolinha. */}
        {Array.from({ length: PONTOS }, (_, i) => {
          const r = RAIO * Math.sqrt((i + 0.5) / PONTOS);
          return (
            <i
              key={i}
              style={
                {
                  "--a": `${((i * AUREO) % 360).toFixed(1)}deg`,
                  "--r": `${r.toFixed(2)}px`,
                  "--i": i,
                  "--o": (1 - 0.55 * (r / RAIO)).toFixed(2),
                } as React.CSSProperties
              }
            />
          );
        })}
      </span>
    );

  if (arte === "codigo")
    return (
      <span className="icone icone-codigo" aria-hidden>
        <b>&lt;</b>
        <b>/</b>
        <b>&gt;</b>
      </span>
    );

  /*
   * O + é DESENHADO, e não o caractere "+" — glifo de fonte não fica no
   * centro da própria caixa, então girando ele o eixo cai fora do
   * cruzamento e o sinal bamboleia em vez de rodar.
   *
   * Repare que não há filho nenhum aqui: os dois traços são PINTADOS na
   * mesma caixa, pelo CSS. Já foram dois elementos, e o problema era que
   * cada um arredondava pra grade de pixels por conta própria — dava pra
   * um ganhar meio pixel de um lado e o outro do outro, e a cruz saía
   * desencontrada mesmo com a geometria exata. Pintados juntos, eles não
   * têm como discordar.
   */
  return <span className="icone icone-mais" aria-hidden />;
}

function ItemNav({
  arte,
  rotulo,
  passo,
  semDestino,
  aoClicar,
}: {
  arte: Arte;
  rotulo: string;
  passo?: number;
  semDestino?: boolean;
  aoClicar?: () => void;
}) {
  return (
    <button
      className="item-nav"
      style={{ "--passo": passo ?? 0 } as React.CSSProperties}
      onClick={aoClicar}
      title={semDestino ? "Ainda não existe" : undefined}
      /*
       * O preenchimento nasce ONDE O MOUSE ENTROU, não no meio do botão.
       * É o mesmo truque do <BotaoIVE> da landing: o JS só anota a
       * coordenada numa variável CSS, e quem cresce o círculo é a
       * transição. Sem isso o efeito é o mesmo pra qualquer entrada e
       * perde a graça — a mão do usuário é que dá a direção.
       */
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
      }}
    >
      <Icone arte={arte} />
      <span>{rotulo}</span>
    </button>
  );
}

/* --- personalizar ---------------------------------------------------- */

/**
 * Você escolhe só o FUNDO. A cor do texto sai calculada pela luminância
 * dele (ver tema.ts), e painel, borda e tons apagados saem de color-mix
 * no CSS. Por isso não existe "tema claro" e "tema escuro" como código
 * separado — existe uma cor, e o resto obedece.
 *
 * Cada amostra mostra a letra na cor de texto que aquele fundo vai gerar,
 * então dá pra ver o contraste antes de clicar.
 */
function Personalizar({
  saude,
  pref,
  aoTrocarVoz,
}: {
  saude: api.Saude | null;
  pref: voz.Preferencias;
  aoTrocarVoz: (p: voz.Preferencias) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [fundo, setFundo] = useState(tema.carregar);

  const doPiper = saude?.fala_vozes ?? [];
  const temVoz = doPiper.length > 0;
  const vozEscolhida = pref.voz || saude?.fala_padrao || doPiper[0]?.nome || "";
  const vozAtual = doPiper.find((v) => v.nome === vozEscolhida);

  function trocar(novo: string) {
    setFundo(novo);
    tema.aplicar(novo);
  }

  return (
    <>
      {aberto && (
        <div className="tema">
          <h3>Cor de fundo</h3>
          <div className="amostras">
            {tema.TEMAS.map((t) => (
              <button
                key={t.fundo}
                className={fundo === t.fundo ? "escolhido" : ""}
                style={{ background: t.fundo, color: tema.textoPara(t.fundo) }}
                onClick={() => trocar(t.fundo)}
                title={t.nome}
                aria-label={t.nome}
              >
                A
              </button>
            ))}
          </div>
          <label className="livre">
            <input
              type="color"
              value={fundo}
              onChange={(e) => trocar(e.target.value)}
            />
            <span>qualquer outra cor</span>
          </label>

          <h3 style={{ marginTop: 16 }}>Voz</h3>
          {!temVoz ? (
            <p className="dica" style={{ padding: 0 }}>
              Nenhuma voz baixada. Rode, na pasta do projeto:
              <br />
              <code>python -m piper.download_voices pt_BR-faber-medium
              --download-dir vozes</code>
            </p>
          ) : (
            <>
              <label className="alternar">
                <input
                  type="checkbox"
                  checked={pref.auto}
                  onChange={(e) => aoTrocarVoz({ ...pref, auto: e.target.checked })}
                />
                <span>Falar as respostas automaticamente</span>
              </label>

              {/* Lista rasa: há uma voz de cada gênero, e agrupar duas
                  opções por motor era mais moldura que conteúdo. O aviso
                  de lentidão continua existindo — virou a linha abaixo,
                  que fala só da voz escolhida. */}
              <select
                className="seletor-voz"
                value={pref.voz || saude?.fala_padrao || doPiper[0]?.nome}
                onChange={(e) => aoTrocarVoz({ ...pref, voz: e.target.value })}
              >
                {doPiper.map((v) => (
                  <option key={v.nome} value={v.nome}>
                    {v.genero === "f" ? "Feminina" : "Masculina"}
                  </option>
                ))}
              </select>

              {vozAtual && !vozAtual.rapida && (
                <p className="dica" style={{ padding: "6px 0 0" }}>
                  Esta voz leva alguns segundos por frase. Boa para frase
                  curta.
                </p>
              )}

              <label className="ritmo">
                <span>ritmo</span>
                <input
                  type="range"
                  min={0.7}
                  max={1.6}
                  step={0.05}
                  value={pref.ritmo}
                  onChange={(e) =>
                    aoTrocarVoz({ ...pref, ritmo: Number(e.target.value) })
                  }
                />
                <b>{pref.ritmo.toFixed(2)}×</b>
              </label>

              <button
                className="testar"
                onClick={() => voz.falar(amostra(vozEscolhida), pref)}
              >
                ▶ ouvir uma amostra
              </button>
            </>
          )}
        </div>
      )}
      <button
        className={`linha ${aberto ? "aberta" : ""}`}
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
      >
        <span className="icone">◐</span>
        <span>Personalizar</span>
      </button>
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
  rodando,
  trilha,
  modo,
  nome,
  aoResponder,
  aoFalar,
  caixa,
}: {
  mensagens: Mensagem[];
  rodando: boolean;
  trilha: string[];
  modo: api.Modo;
  nome: string;
  aoResponder: AoResponder;
  aoFalar: (t: string) => void;
  caixa: React.ReactNode;
}) {
  const vazio = mensagens.length === 0;
  const fim = useRef<HTMLDivElement>(null);
  // Com um cartão aberto quem está devendo resposta é a pessoa, não a IVE.
  const esperando = mensagens.some(
    (m) => (m.tipo === "plano" || m.tipo === "pergunta") && m.pergunta && !m.decisao,
  );

  useEffect(() => {
    fim.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagens.length, rodando, trilha.length]);

  /*
   * A caixa fica no MESMO lugar da árvore com e sem conversa. Se ela morasse
   * dentro de cada ramo, a primeira mensagem (ou um aviso de anexo) a
   * remontaria, e o que a pessoa estava escrevendo sumiria.
   */
  return (
    <main className={`principal ${vazio ? "hero" : ""}`}>
      {vazio ? (
        <Recepcao nome={nome} />
      ) : (
        <div className="conversa">
          {mensagens.map((m, i) => (
            <Balao key={i} m={m} modo={modo} aoFalar={aoFalar} aoResponder={aoResponder} />
          ))}
          {rodando && (
            // O balão em andamento: a trilha ao vivo do que a IVE está
            // fazendo, linha por linha, até a resposta chegar.
            <div className="balao ive andamento">
              {trilha.length > 0 && (
                <ul className="trilha">
                  {trilha.map((linha, i) => (
                    <li key={i} title={linha.trim()}>{linha.trim()}</li>
                  ))}
                </ul>
              )}
              <div className="pensando">
                {esperando ? "Esperando a sua resposta no cartão." : "pensando…"}
              </div>
            </div>
          )}
          <div ref={fim} />
        </div>
      )}
      <div className="ancora sobe">{caixa}</div>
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
    return <div className="balao erro">{m.texto}</div>;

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
          {m.meta.conversa && " · só conversa"}
        </span>
        {m.texto.trim() && (
          <button
            className="ouvir"
            onClick={() => aoFalar(m.texto)}
            title="Ouvir esta resposta"
            aria-label="Ouvir esta resposta"
          >
            ▶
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
      <div className="marca-centrada">
        <Marca altura={40} />
      </div>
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
