/**
 * Cliente do servidor Python.
 *
 * Este arquivo é a costura vista do lado TypeScript — e é o pedaço que
 * o React Native vai reaproveitar inteiro depois. Por isso ele não sabe
 * nada de React: só tipos e fetch.
 *
 * A separação das duas famílias está aqui de propósito:
 *   mandarMensagem()    → passa pelo modelo (intenção vaga)
 *   chamarFerramenta()  → chama a automação direto (intenção exata)
 */

const BASE = "/api";

export type VozDoServidor = {
  nome: string;      // nome do modelo, usado no pedido
  motor: string;     // piper | kokoro
  genero: string;    // m | f | ? — e o proprio rotulo no seletor
  rotulo?: string;   // só as emprestadas do VoiceStudio têm nome próprio
  rapida: boolean;   // false = varios segundos por frase
};

/** Um modelo que a pessoa pode escolher. `motivo` só vem quando não está pronto. */
export type Modelo = {
  motor: "local" | "anthropic";
  modelo: string;
  pronto: boolean;
  motivo: string;
};

export type Saude = {
  ok: boolean;
  motor: string;
  motor_descricao: string;
  motor_pronto: boolean;
  motor_motivo: string;
  motores: string[];
  modelos: Modelo[];
  modelo: string;
  modelo_local: string;
  tem_chave: boolean;
  pasta_dados: string;
  ferramentas: string[];
  max_iteracoes: number;

  // ouvir (Whisper local)
  voz_modelo: string;
  voz_carregada: boolean;
  // falar. Lista vazia = nenhuma voz baixada, e a interface esconde a
  // opcao em vez de oferecer algo que vai falhar.
  fala_vozes: VozDoServidor[];
  fala_padrao: string;
};

export type Ferramenta = {
  name: string;
  description: string;
  input_schema: { properties?: Record<string, unknown>; required?: string[] };
  // leitura = só olha · rascunho = cópia que a IVE nunca salva ·
  // mundo = efeito de verdade, confirmado um por um. Ver ive/registry.py.
  efeito: "leitura" | "rascunho" | "mundo";
  escrita: boolean;
};

export type Resultado = {
  resposta: string;
  execucao_id: number;
  passos: number;
  status: string;
  motor: string;
  tokens_in: number;
  tokens_out: number;
  cache_criacao: number;
  cache_leitura: number;
  /** Respondeu sem ferramenta nenhuma (botão "Só conversa" ou o porteiro).
      Em conversa antiga não vem: o registro não guarda isso. */
  conversa?: boolean;
  trilha: string[];
};

export type Execucao = {
  id: number;
  iniciada_em: string;
  pedido: string;
  status: string;
  tokens_in: number;
  tokens_out: number;
};

export class ErroDoServidor extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

async function pedir<T>(rota: string, opcoes?: RequestInit): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(`${BASE}${rota}`, {
      headers: { "Content-Type": "application/json" },
      ...opcoes,
    });
  } catch {
    // Causa quase certa: o servidor Python não está de pé.
    throw new ErroDoServidor(0, "Servidor fora do ar. Rode: uvicorn ive.servidor:app");
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroDoServidor(
      resposta.status,
      corpo?.detail ?? `Erro ${resposta.status}`,
    );
  }
  return corpo as T;
}

export const saude = () => pedir<Saude>("/saude");
export const ferramentas = () => pedir<Ferramenta[]>("/ferramentas");
export const historico = () => pedir<Execucao[]>("/historico");

/**
 * Ações de MUNDO que esta interface libera sem perguntar.
 *
 * O servidor nega toda ação de mundo por padrão, e na sessão ele pergunta
 * antes de cada uma. Esta lista existe para a pessoa não precisar clicar
 * "sim" a cada música.
 *
 * A lista NÃO vale para escrita em rascunho (planilha): essa é decidida
 * olhando o plano, e o servidor ignora qualquer nome dela aqui.
 *
 * `tocar_musica` está aqui por uma decisão consciente sobre CONSEQUÊNCIA:
 * o pior caso é sair a faixa errada, e isso custa um "não, a outra". Uma
 * ferramenta que mandasse e-mail ou apagasse arquivo NÃO entra nesta
 * lista sem uma tela de confirmação antes.
 *
 * O que a lista preserva: liberar esta porta não libera a casa. Qualquer
 * escrita futura que apareça no cardápio continua barrada até alguém
 * escrever o nome dela aqui, de propósito.
 */
const ESCRITAS_LIBERADAS = ["tocar_musica"];

/** Não passa pelo modelo. Instantâneo e de graça. */
export const chamarFerramenta = (nome: string, entrada: Record<string, unknown>) =>
  pedir<unknown>(`/ferramentas/${nome}`, {
    method: "POST",
    body: JSON.stringify(entrada),
  });

export type Transcricao = {
  texto: string;
  idioma: string;
  duracao: number;
  confianca: number;
  segmentos: number;
  modelo: string;
};

/**
 * Áudio -> texto, com Whisper rodando no servidor local.
 *
 * Não passa pelo `pedir()` porque FormData precisa que o NAVEGADOR defina
 * o Content-Type — ele inclui o `boundary` do multipart. Definir na mão
 * quebra o upload de um jeito difícil de diagnosticar.
 */
export async function ouvir(audio: Blob): Promise<Transcricao> {
  const pacote = new FormData();
  pacote.append("audio", audio, "clipe.webm");

  let resposta: Response;
  try {
    resposta = await fetch(`${BASE}/voz/ouvir`, { method: "POST", body: pacote });
  } catch {
    throw new ErroDoServidor(0, "Servidor fora do ar.");
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroDoServidor(resposta.status, corpo?.detail ?? `Erro ${resposta.status}`);
  }
  return corpo as Transcricao;
}

/* --- sessão: a conversa de vários turnos ------------------------------ */
/*
 * A sessão é a conversa: a IVE propõe um plano, espera você aprovar,
 * pergunta no meio, para quando você manda. O turno roda no servidor, e a
 * tela acompanha por SSE (ouvirSessao). A voz usa esta mesma sessão.
 *
 * Os tipos abaixo espelham ive/plano.py e ive/sessao.py. Se mudar lá,
 * muda aqui.
 */

export type Modo = "automatico" | "passo_a_passo";

export type Passo = {
  numero: number;
  descricao: string;
  ferramenta: string;
  alvo: string;
  faixa: string;
  reversivel: boolean;
};

export type Limite = {
  o_que: string;
  categoria: "falta_mao" | "falta_acesso" | "fora_do_escopo";
};

export type Plano = {
  entendimento: string;
  passos: Passo[];
  tamanho: string;
  limites: Limite[];
  precisa_do_usuario: string[];
};

export type Pergunta = {
  id: number;
  categoria: "plano" | "passo" | "fora_do_plano" | "mundo";
  resumo: string;
  passo: Passo | null;
  plano: Plano | null;
};

export type EstadoSessao = "pronta" | "rodando" | "esperando_voce" | "encerrada";

/** O resultado de um turno — o mesmo do /executar, menos a trilha. */
export type ResultadoTurno = Omit<Resultado, "trilha">;

/*
 * União discriminada: o campo `tipo` diz qual formato o resto tem. Num
 * `switch (e.tipo)`, o TypeScript estreita o tipo sozinho em cada `case` —
 * dentro de `case "plano"` ele já sabe que existe `e.plano`.
 */
/** `t` = quando aconteceu, em segundos desde 1970. */
export type Evento = { n: number; t: number } & (
  | { tipo: "estado"; estado: EstadoSessao }
  | { tipo: "trilha"; texto: string }
  /** O que a pessoa pediu, em qualquer uma das telas. */
  | { tipo: "pedido"; texto: string }
  /** `passo` = o número dele no plano aprovado, se for um deles. */
  | { tipo: "ferramenta"; nome: string; fase: "comecou" | "terminou"; passo: number | null }
  /** Contado pela ferramenta, e nunca pelo modelo. */
  | { tipo: "andamento"; feitos: number; total: number; oque: string }
  /** O resultado inteiro de uma ferramenta de tabela: ver dados.ts. */
  | { tipo: "dados"; nome: string; resultado: unknown }
  /** Reconheceu um trabalho que já fez. `texto` = o pedido daquela vez. */
  | { tipo: "lembrou"; texto: string }
  | { tipo: "plano"; plano: Plano }
  | { tipo: "pergunta"; pergunta: Pergunta }
  | { tipo: "pergunta_respondida"; id: number; aprovado: boolean }
  | { tipo: "resposta"; resultado: ResultadoTurno }
  | { tipo: "erro"; texto: string }
);

export const criarSessao = (modelo?: Modelo | null) =>
  pedir<{ id: string }>("/sessoes", {
    method: "POST",
    body: JSON.stringify({
      motor: modelo?.motor ?? null,
      modelo: modelo?.modelo ?? null,
      permitir: ESCRITAS_LIBERADAS,
    }),
  });

/** As conversas vivas no servidor. `eventos` = quantos cada uma já teve. */
export const sessoesAbertas = () =>
  pedir<{ id: string; estado: EstadoSessao; eventos: number }[]>("/sessoes");

/* --- o registro: conversas antigas, mapa e rotinas ------------------- */

export type ChamadaDoRegistro = {
  momento: string; ferramenta: string; entrada: string | null; saida: string | null;
  erro: string | null; ms: number | null;
};
export type DecisaoDoRegistro = {
  momento: string; tipo: string; resumo: string | null; aprovado: number;
  motivo: string | null; dados: string | null;
};
export type TurnoDoRegistro = {
  id: number; iniciada_em: string; encerrada_em: string | null; pedido: string;
  resposta: string | null; status: string; modelo: string | null;
  tokens_in: number; tokens_out: number;
  chamadas: ChamadaDoRegistro[]; decisoes: DecisaoDoRegistro[];
};
export type ConversaNaLista = { sessao: string; titulo: string; quando: string; turnos: number };
export type Rotina = { nome: string; titulo: string; pedido: string };

export const conversas = () => pedir<ConversaNaLista[]>("/conversas");
export const conversaDoRegistro = (sessao: string) =>
  pedir<{ sessao: string; turnos: TurnoDoRegistro[] }>(`/conversas/${sessao}`);
/** `importa` = a falta dela merece um sinal na barra. */
export type Conexao = {
  id: string; nome: string; estado: "ligada" | "desligada" | "problema"; frase: string; importa: boolean;
};
export const conexoes = () => pedir<Conexao[]>("/conexoes");
export const rotinas = () => pedir<Rotina[]>("/rotinas");

/** Volta na hora (202). O que a IVE faz chega pelo ouvirSessao. */
/**
 * conversa=true: a iVE responde e interpreta sem ferramenta nenhuma.
 * false não desliga a conversa — deixa o porteiro decidir. Ver ive/conversa.py.
 */
export const mandarMensagem = (id: string, texto: string, conversa = false) =>
  pedir<void>(`/sessoes/${id}/mensagens`, {
    method: "POST",
    body: JSON.stringify({ texto, conversa }),
  });

export const responder = (
  id: string,
  perguntaId: number,
  aprovado: boolean,
  modo?: Modo,
  motivo?: string,
) =>
  pedir<void>(`/sessoes/${id}/respostas`, {
    method: "POST",
    body: JSON.stringify({
      pergunta: perguntaId,
      aprovado,
      modo: modo ?? "",
      motivo: motivo ?? "",
    }),
  });

/**
 * Manda um arquivo para a conversa. Ele cai em dados/anexos/<sessão>/ —
 * dentro da jaula, onde as ferramentas da IVE enxergam — e entra na
 * próxima mensagem como "anexei isto".
 *
 * Mesmo cuidado do ouvir(): FormData, e o Content-Type fica com o
 * navegador (ele põe o `boundary` do multipart).
 */
export async function anexar(id: string, arquivo: File): Promise<{ caminho: string }> {
  const pacote = new FormData();
  pacote.append("arquivo", arquivo, arquivo.name);

  let resposta: Response;
  try {
    resposta = await fetch(`${BASE}/sessoes/${id}/anexos`, { method: "POST", body: pacote });
  } catch {
    throw new ErroDoServidor(0, "Servidor fora do ar.");
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroDoServidor(resposta.status, corpo?.detail ?? `Erro ${resposta.status}`);
  }
  return corpo as { caminho: string };
}

/** Muda o modo do plano que já foi aprovado nesta conversa, se houver um. */
export const trocarModo = (id: string, modo: Modo) =>
  pedir<void>(`/sessoes/${id}/modo`, { method: "PUT", body: JSON.stringify({ modo }) });

export const pararSessao = (id: string) =>
  pedir<void>(`/sessoes/${id}/parar`, { method: "POST" });

/**
 * `keepalive` deixa o pedido sair mesmo com a aba fechando: é por ele que
 * a sessão não fica órfã no servidor quando a pessoa fecha ou recarrega.
 */
export const encerrarSessao = (id: string) =>
  pedir<void>(`/sessoes/${id}`, { method: "DELETE", keepalive: true });

/**
 * Escuta o que a IVE está fazendo, evento por evento, a partir do `desde`.
 *
 * EventSource é o cliente de SSE que já vem no navegador. Se a conexão
 * cair, ELE reconecta sozinho e manda o cabeçalho Last-Event-ID com o
 * último número que viu — o servidor continua dali, sem repetir nada.
 *
 * Acompanha a conversa INTEIRA (`seguir=1`), e não um turno só: o próximo
 * pedido pode vir da outra tela. Só fecha quando a conversa é encerrada;
 * sem o close() o navegador entenderia como queda e reconectaria pra
 * sempre. Devolve a função que fecha antes.
 */
export function ouvirSessao(
  id: string,
  desde: number,
  aoEvento: (e: Evento) => void,
  aoFalhar?: () => void,
): () => void {
  const fonte = new EventSource(`${BASE}/sessoes/${id}/eventos?desde=${desde}&seguir=1`);
  fonte.onmessage = (m) => {
    const e = JSON.parse(m.data) as Evento;
    aoEvento(e);
    if (e.tipo === "estado" && e.estado === "encerrada") fonte.close();
  };
  fonte.onerror = () => {
    // CLOSED = o navegador desistiu (ex.: 404, servidor reiniciou e a
    // sessão sumiu). Enquanto está só reconectando, não é falha ainda.
    if (fonte.readyState === EventSource.CLOSED) aoFalhar?.();
  };
  return () => fonte.close();
}
