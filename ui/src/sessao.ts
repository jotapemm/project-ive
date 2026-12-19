/**
 * A sessão com o servidor, do jeito que a janela e a ilha usam.
 *
 * O conteúdo é sempre do servidor: cada tela lê os eventos e monta a conversa
 * (conversa.ts). Entre as duas só se combina QUAL é a conversa atual, pelo
 * localStorage, que elas dividem.
 *
 * No navegador é diferente: uma aba, uma conversa, que termina ao fechar.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { decidir, semEfeito } from "./cartoes";
import { casca } from "./casca";
import { aplicar, descansar, VAZIA, type Conversa, type Mensagem } from "./conversa";

const CHAVE = "ive-sessao";
/** Quanto tempo ela fica satisfeita depois de terminar um trabalho. */
const FESTA = 4000;
/** Quanto dura a piscadinha de quem reconheceu o trabalho. */
const PISCADA = 1500;
/** Recusas que falam de UM arquivo: nome ruim, grande demais, tipo errado. */
const DO_ARQUIVO = [400, 413, 415];

const SESSAO_PERDIDA =
  "A iVE reiniciou e esqueceu a conversa anterior (e os anexos dela). Sigo numa conversa nova.";
/** Quantas vezes tentar de novo um fluxo que caiu. */
const RELIGAR = 4;
const FIO_PERDIDO =
  "Perdi o fio desta conversa. Nada foi salvo por mim. Pode pedir de novo, que eu começo outra.";

/** O texto que fica no cartão depois de respondido. */
function textoDaDecisao(aprovado: boolean, modo?: api.Modo, motivo?: string): string {
  if (!aprovado) return motivo ? `Recusado: ${motivo}` : "Recusado.";
  if (modo === "automatico") return "Aprovado — a iVE segue sozinha e para se sair do plano.";
  if (modo === "passo_a_passo") return "Aprovado passo a passo — cada passo pede um sim.";
  return "Aprovado.";
}

/** "Novo" no meio do caminho: o que estava em andamento para, sem erro na tela. */
class Desistiu extends Error {}

const perdida = (e: unknown) => e instanceof api.ErroDoServidor && e.status === 404;

/** Só no app: lá as duas telas têm que estar na mesma conversa. */
function combinar(id: string | null) {
  if (!casca) return;
  if (id) localStorage.setItem(CHAVE, id);
  else localStorage.removeItem(CHAVE);
}

export function useSessao({ modelo, soConversa, aoPerguntar, aoConcluir }: {
  modelo: api.Modelo | null;
  /** Ligado: este pedido vai sem ferramenta nenhuma. */
  soConversa: boolean;
  /* Os dois só valem para o que foi pedido NESTA tela, e ao vivo: senão a
     ilha e a janela falariam a mesma resposta ao mesmo tempo. */
  aoPerguntar?: (p: api.Pergunta) => void;
  aoConcluir?: (texto: string) => void;
}) {
  const [conversa, setConversa] = useState(VAZIA);
  // O que a pessoa acabou de mandar e o servidor ainda não confirmou.
  const [enviando, setEnviando] = useState<string | null>(null);
  const [fechou, setFechou] = useState(false);
  const [lembrou, setLembrou] = useState(false);
  const [id, setId] = useState<string | null>(null); // o da sessão, para a tela
  // Quantas mensagens já estavam na conversa quando esta tela chegou.
  const [deAntes, setDeAntes] = useState(0);
  const [anexando, setAnexando] = useState(false);
  // Os nomes que ainda vão junto da próxima mensagem...
  const [anexos, setAnexos] = useState<string[]>([]);
  // ...e os caminhos de TUDO que já foi anexado, enviado ou não.
  const [daConversa, setDaConversa] = useState<string[]>([]);

  /*
   * O valor de verdade mora em refs: os eventos chegam por um callback que
   * precisa do valor ATUAL, e um state lido ali dentro seria o de quando o
   * callback nasceu.
   */
  const atual = useRef(VAZIA);
  const sessao = useRef<string | null>(null);
  const fecharFluxo = useRef<(() => void) | null>(null);
  const tentativas = useRef(0); // de religar o fluxo, sem nenhum evento no meio
  const saindo = useRef(false); // a página está fechando: o fluxo cai junto, e tudo bem
  const passado = useRef(0); // eventos antes deste número já tinham acontecido
  const minha = useRef(false); // o turno em andamento foi pedido aqui
  // Sobe a cada conversa encerrada: é como um envio de pasta em andamento
  // descobre que a conversa dele acabou.
  const geracao = useRef(0);
  const avisos = useRef({ aoPerguntar, aoConcluir });
  avisos.current = { aoPerguntar, aoConcluir };

  function mudar(f: (c: Conversa) => Conversa) {
    atual.current = f(atual.current);
    setConversa(atual.current);
  }
  const avisar = (m: Mensagem) => mudar((c) => ({ ...c, mensagens: [...c.mensagens, m] }));

  useEffect(() => {
    if (!fechou) return;
    const id = setTimeout(() => setFechou(false), FESTA);
    return () => clearTimeout(id);
  }, [fechou]);
  useEffect(() => {
    if (!lembrou) return;
    const id = setTimeout(() => setLembrou(false), PISCADA);
    return () => clearTimeout(id);
  }, [lembrou]);

  /* --- ouvir ---------------------------------------------------------- */

  function aoEvento(e: api.Evento) {
    const antes = atual.current;
    mudar((c) => aplicar(c, e));
    if (atual.current === antes) return; // repetido
    tentativas.current = 0;
    if (e.tipo === "pedido") {
      setEnviando(null);
      setAnexos([]); // foram junto com esta mensagem
      setFechou(false);
    }
    if (e.n < passado.current) {
      setDeAntes(atual.current.mensagens.length);
      return;
    }
    if (atual.current.terminados > antes.terminados) setFechou(true);
    if (atual.current.lembradas > antes.lembradas) setLembrou(true);
    if (!minha.current) return;
    if (e.tipo === "pergunta") avisos.current.aoPerguntar?.(e.pergunta);
    if (e.tipo === "resposta") avisos.current.aoConcluir?.(e.resultado.resposta);
    if (e.tipo === "estado" && e.estado === "pronta") minha.current = false;
  }

  function seguir(id: string, jaHouve = 0) {
    fecharFluxo.current?.();
    sessao.current = id;
    setId(id);
    passado.current = jaHouve;
    fecharFluxo.current = api.ouvirSessao(id, atual.current.proximo, aoEvento, () => caiu(id));
  }

  /**
   * O fluxo fechou. Pode ter sido só ele: a conversa continua no servidor, e
   * a outra tela pode estar no meio dela. Só desiste se ela sumiu de lá.
   */
  async function caiu(id: string) {
    if (saindo.current || sessao.current !== id) return;
    for (; tentativas.current < RELIGAR; tentativas.current++) {
      const abertas = await api.sessoesAbertas().catch(() => null);
      if (sessao.current !== id) return; // enquanto isso, a pessoa pediu outra
      if (abertas?.some((x) => x.id === id)) {
        tentativas.current++;
        return seguir(id, passado.current);
      }
      if (abertas) break; // o servidor está de pé, e ela não está lá
      await new Promise((r) => setTimeout(r, 500));
      if (sessao.current !== id) return;
    }
    // No navegador ninguém mais tem o botão de parar: encerra lá também.
    if (!casca) api.encerrarSessao(id).catch(() => {});
    esquecer();
    avisar({ tipo: "erro", texto: FIO_PERDIDO });
  }

  /** Esquece a sessão só aqui na tela, sem falar com o servidor. */
  function esquecer() {
    fecharFluxo.current?.();
    fecharFluxo.current = null;
    sessao.current = null;
    setId(null);
    minha.current = false;
    setEnviando(null);
    setAnexos([]); // os arquivos ficaram na sessão que se foi
    setDaConversa([]);
    mudar((c) => ({ ...descansar(c), mensagens: semEfeito(c.mensagens), plano: null, proximo: 0 }));
  }

  /** Fecha a conversa no servidor. A próxima mensagem abre outra. */
  function encerrar() {
    geracao.current += 1;
    if (sessao.current) api.encerrarSessao(sessao.current).catch(() => {});
    esquecer();
    combinar(null);
  }

  function limpar() {
    geracao.current += 1;
    esquecer();
    mudar(() => VAZIA);
    setDeAntes(0);
    setFechou(false);
  }

  function novo() {
    encerrar();
    limpar();
  }

  useEffect(() => {
    const sair = () => (saindo.current = true);
    window.addEventListener("pagehide", sair);
    return () => window.removeEventListener("pagehide", sair);
  }, []);

  // No app: entra na conversa que já estiver aberta, e troca junto com a
  // outra tela.
  useEffect(() => {
    if (!casca) return;
    const guardada = localStorage.getItem(CHAVE);
    if (guardada)
      api.sessoesAbertas().then((abertas) => {
        const s = abertas.find((x) => x.id === guardada);
        if (s && !sessao.current) seguir(s.id, s.eventos);
      }).catch(() => {});
    const mexeram = (e: StorageEvent) => {
      if (e.key !== CHAVE || e.newValue === sessao.current) return;
      limpar();
      if (e.newValue) seguir(e.newValue);
    };
    window.addEventListener("storage", mexeram);
    return () => {
      window.removeEventListener("storage", mexeram);
      fecharFluxo.current?.();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // No navegador: fechou a aba ou recarregou, e o React não desmonta nada.
  // A sessão ficaria viva no servidor, num turno automático, escrevendo no
  // rascunho sem ninguém para apertar PARAR.
  useEffect(() => {
    if (casca) return;
    const sair = () => {
      if (sessao.current) api.encerrarSessao(sessao.current).catch(() => {});
    };
    window.addEventListener("pagehide", sair);
    return () => {
      window.removeEventListener("pagehide", sair);
      encerrar();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- falar ----------------------------------------------------------- */

  /** A sessão nasce no primeiro envio, com o modelo escolhido na hora. */
  async function garantir(): Promise<string> {
    if (sessao.current) return sessao.current;
    const daqui = geracao.current;
    const { id } = await api.criarSessao(modelo);
    if (geracao.current !== daqui) {
      api.encerrarSessao(id).catch(() => {}); // nasceu para uma conversa que já acabou
      throw new Desistiu();
    }
    seguir(id);
    combinar(id);
    return id;
  }

  /**
   * Faz algo na sessão. Se o servidor a esqueceu — ele reiniciou —, avisa e
   * tenta UMA vez numa conversa nova.
   *
   * Se a pessoa apertou "Novo" nesse meio-tempo, lança Desistiu: um 404 aí é
   * a conversa que ELA fechou, e não o servidor que reiniciou.
   */
  async function naSessao<T>(fazer: (id: string) => Promise<T>): Promise<T> {
    const daqui = geracao.current;
    const conferir = () => {
      if (geracao.current !== daqui) throw new Desistiu();
    };
    try {
      const feito = await fazer(await garantir());
      conferir();
      return feito;
    } catch (e) {
      conferir();
      if (!perdida(e)) throw e;
      esquecer();
      avisar({ tipo: "aviso", texto: SESSAO_PERDIDA });
      const feito = await fazer(await garantir());
      conferir();
      return feito;
    }
  }

  async function enviar(texto: string) {
    if (!texto.trim() || atual.current.rodando || enviando !== null) return;
    setEnviando(texto);
    setFechou(false);
    minha.current = true;
    try {
      await naSessao((id) => {
        minha.current = true; // uma sessão nova no meio do caminho zera isto
        return api.mandarMensagem(id, texto, soConversa);
      });
    } catch (e) {
      if (e instanceof Desistiu) return;
      minha.current = false;
      setEnviando(null);
      avisar({ tipo: "voce", texto });
      avisar({ tipo: "erro", texto: (e as Error).message });
    }
  }

  /**
   * Escolher arquivo já abre a sessão, se ainda não houver uma. Devolve
   * quantos chegaram.
   */
  async function anexar(arquivos: File[]): Promise<number> {
    let foram = 0;
    setAnexando(true);
    for (const arquivo of arquivos) {
      try {
        const { caminho } = await naSessao((id) => api.anexar(id, arquivo));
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
        avisar({ tipo: "erro", texto: doArquivo ? `${arquivo.name}: ${message}` : message });
        // Problema da IVE, e não do arquivo: os próximos dariam no mesmo.
        if (!doArquivo) break;
      }
    }
    setAnexando(false);
    return foram;
  }

  /** Devolve se a resposta chegou: se não chegou, o cartão mostra os botões de novo. */
  async function responder(
    perguntaId: number, aprovado: boolean, modo?: api.Modo, motivo?: string,
  ): Promise<boolean> {
    if (!sessao.current) return true; // o cartão já foi fechado junto com ela
    try {
      await api.responder(sessao.current, perguntaId, aprovado, modo, motivo);
      mudar((c) => ({
        ...c,
        mensagens: decidir(c.mensagens, perguntaId, textoDaDecisao(aprovado, modo, motivo), true),
      }));
      return true;
    } catch (e) {
      // 409: a outra tela respondeu primeiro, e o evento já fechou o cartão.
      if (e instanceof api.ErroDoServidor && e.status === 409) return true;
      if (perdida(e)) {
        // O servidor reiniciou: a pergunta morreu junto. Botão de novo não adianta.
        esquecer();
        avisar({ tipo: "aviso", texto: SESSAO_PERDIDA });
        return true;
      }
      avisar({ tipo: "erro", texto: (e as Error).message });
      return false;
    }
  }

  function parar() {
    if (!sessao.current) return;
    api.pararSessao(sessao.current).catch((e) => avisar({ tipo: "erro", texto: (e as Error).message }));
  }

  /** Um plano já aprovado muda de modo na hora, e não só no próximo. */
  function trocarModo(m: api.Modo) {
    if (!sessao.current) return;
    api.trocarModo(sessao.current, m).catch((e) => {
      if (perdida(e)) return; // o plano se foi junto
      avisar({
        tipo: "erro",
        texto: "Não consegui mudar o modo do plano em andamento. Se precisar, use o Parar.",
      });
    });
  }

  return {
    ...conversa,
    // O pedido aparece na hora, antes de o servidor confirmar.
    mensagens: enviando === null
      ? conversa.mensagens
      : [...conversa.mensagens, { tipo: "voce", texto: enviando } satisfies Mensagem],
    rodando: conversa.rodando || enviando !== null,
    id, fechou, lembrou, deAntes, anexos, anexando, daConversa,
    enviar, anexar, responder, parar, trocarModo, novo, encerrar, avisar,
    temSessao: () => sessao.current !== null,
    /** Guarda a conversa de agora. Devolve quem responde se ela ainda é a mesma. */
    marcar: () => {
      const daqui = geracao.current;
      return () => geracao.current === daqui;
    },
  };
}
