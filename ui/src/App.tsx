/**
 * A tela da IVE: a barra, a conversa e a caixa.
 *
 * A conversa com o servidor mora no sessao.ts, que a ilha também usa. Aqui é
 * só a janela grande: o que ela mostra e o que cada botão faz.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "./api";
import * as avancado from "./avancado";
import * as escolha from "./escolha";
import * as modos from "./modo";
import * as pessoa from "./pessoa";
import * as soConversa from "./soConversa";
import * as voz from "./voz";
import { Antiga } from "./Antiga";
import { Barra } from "./Barra";
import { Base, type Aba } from "./Base";
import { Caixa } from "./Caixa";
import { casca } from "./casca";
import type { Expressao } from "./cara";
import type { Comando } from "./comandos";
import { fazendo, pendenteDe, ultimoTurno, type Mensagem } from "./conversa";
import { pendencias, tabelaDe } from "./dados.ts";
import { Direto } from "./Direto";
import { expressaoDe } from "./expressao";
import { falaDaPergunta } from "./frases";
import { useDormindo, useFala, useGuardado } from "./ganchos";
import { Mapa } from "./Mapa";
import { subirMare } from "./mar";
import { Marca } from "./Marca";
import { modeloDaVez } from "./modelo";
import { ModoVoz } from "./ModoVoz";
import { Ondas } from "./Ondas";
import { PainelPlano } from "./PainelPlano";
import { CartaoPergunta, CartaoPlano } from "./Plano";
import { Presenca } from "./Presenca";
import { Recepcao } from "./Recepcao";
import { mensagensDe, tabelaDoRegistro, terminalDe } from "./registro.ts";
import { useSessao } from "./sessao";
import { Tabela } from "./Tabela";
import { Terminal } from "./Terminal";
import { Traco } from "./Traco";
import { Entrada } from "./Entrada";
import "./painel.css";

const CAIXA_DE_SOM = "M11 5 6 9H3v6h3l5 4zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11";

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

export default function App() {
  const [saude, setSaude] = useState<api.Saude | null>(null);
  const [erroInicial, setErroInicial] = useState<string | null>(null);
  // A escolha do modelo vale para as duas telas, e só até fechar o programa:
  // um modelo pago não pode ficar ligado de um dia para o outro sem querer.
  const [escolhido, setEscolhido] = useGuardado(escolha.CHAVE, escolha.carregar, escolha.guardar);
  const modelo = modeloDaVez(saude, escolhido);
  const [modo, setModo] = useGuardado(modos.CHAVE, modos.carregar, modos.guardar);
  const [conversando, setConversando] = useGuardado(soConversa.CHAVE, soConversa.carregar, soConversa.guardar);
  const [nome, setNome] = useGuardado(pessoa.CHAVE, pessoa.carregar, pessoa.guardar);
  const [vozPref, setVozPref] = useGuardado(voz.CHAVE, voz.carregar, voz.guardar);
  const { falando, falar, calar } = useFala(vozPref);
  const [modoVoz, setModoVoz] = useState(false);
  const [tecnico, setTecnico] = useGuardado(avancado.CHAVE, avancado.carregar, avancado.guardar);

  const s = useSessao({
    modelo,
    soConversa: conversando,
    // Na voz a pessoa pode nem estar olhando: ela avisa que parou.
    aoPerguntar: (p) => modoVoz && falar(falaDaPergunta(p.categoria, p.plano?.entendimento)),
    aoConcluir: (texto) => (vozPref.auto || modoVoz) && falar(texto),
  });
  const dormindo = useDormindo(s.rodando);

  // Avisa o aplicativo que ela espera pela pessoa. Daqui, e não da ilha,
  // porque a ilha pode estar desligada, e esta tela vive mesmo escondida.
  const pendente = pendenteDe(s.mensagens);
  const esperando = !!pendente;
  useEffect(() => casca?.ilha.vez(esperando), [esperando]);

  // O texto com que a caixa nasce: a pergunta da landing (a função já limpa a
  // URL ao ler) ou o que estava escrito antes de ir para a voz.
  const [ditado, setDitado] = useState(() => ({ texto: lerPergunta(), n: 0 }));
  const ditar = (texto: string) => setDitado((d) => ({ texto, n: d.n + 1 }));

  const buscarSaude = () => api.saude().then(setSaude);

  useEffect(() => {
    subirMare(); // a onda da chegada, junto com o conteúdo que sobe
    buscarSaude().catch((e) => setErroInicial(e.message));
  }, []);

  function enviar(texto: string) {
    // Já foi: não pode voltar para a caixa depois da voz. Sem mudar o `n`,
    // porque a caixa já se limpou sozinha.
    setDitado((d) => ({ ...d, texto: "" }));
    // Estava "não pronto" e a pessoa tentou assim mesmo: confere de novo.
    if (!modelo?.pronto) buscarSaude().catch(() => {});
    s.enviar(texto);
  }

  /* --- o registro: as conversas, as rotinas e o mapa --------------------- */

  const [conversas, setConversas] = useState<api.ConversaNaLista[]>([]);
  const [rotinas, setRotinas] = useState<api.Rotina[]>([]);
  useEffect(() => {
    api.rotinas().then(setRotinas).catch(() => {});
  }, []);
  // Muda a lista quando um pedido entra e quando ele termina.
  useEffect(() => {
    api.conversas().then(setConversas).catch(() => {});
  }, [s.id, s.rodando]);

  // Uma conversa antiga aberta para ler. A de agora continua andando atrás.
  const [antiga, setAntiga] = useState<{ sessao: string; turnos: api.TurnoDoRegistro[] } | null>(null);
  async function verConversa(sessao: string) {
    if (sessao === s.id) return setAntiga(null);
    try {
      setAntiga(await api.conversaDoRegistro(sessao));
    } catch (e) {
      s.avisar({ tipo: "erro", texto: (e as Error).message });
    }
  }

  const [aba, setAba] = useState<Aba | null>(null);
  const [filtro, setFiltro] = useState<string | null>(null);

  // O mapa da conversa de agora também vem do registro, e se refaz a cada
  // passo. Só quando alguém está olhando.
  const [turnos, setTurnos] = useState<api.TurnoDoRegistro[]>([]);
  const olhandoMapa = tecnico && aba === "mapa" && !antiga;
  useEffect(() => {
    if (!olhandoMapa) return;
    if (!s.id) return setTurnos([]);
    let vale = true;
    api.conversaDoRegistro(s.id).then((c) => vale && setTurnos(c.turnos)).catch(() => {});
    return () => {
      vale = false;
    };
  }, [olhandoMapa, s.id, s.terminal.length]);

  const deAgora = useMemo(
    () => (s.dados ? tabelaDe(s.dados.nome, s.dados.resultado) : null), [s.dados]);
  const daAntiga = useMemo(() => (antiga ? tabelaDoRegistro(antiga.turnos) : null), [antiga]);
  const cortada = daAntiga === "cortada";
  const tabela = antiga ? (cortada ? null : daAntiga) : deAgora;
  // Chegou tabela: abre embaixo, a não ser que a pessoa esteja vendo outra aba.
  useEffect(() => {
    setFiltro(null);
    if (tabela) setAba((a) => a ?? "tabela");
  }, [tabela]);

  /** Comando de barra. Os de ferramenta rodam direto, sem modelo no meio. */
  async function comando(c: Comando, argumento: string) {
    if (c.nome === "novo") return limpar();
    if (c.nome === "voz") return setModoVoz(true);
    s.avisar({ tipo: "voce", texto: `/${c.nome} ${argumento}`.trim() });
    // Leitura demorada e "Novo" no meio: o resultado não cai na conversa nova.
    const aindaVale = s.marcar();
    const mostrar = (m: Mensagem) => aindaVale() && s.avisar(m);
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
    setAntiga(null);
    setAba(null);
    s.novo();
  }

  /** Escreve na caixa, e não envia: quem manda é a pessoa. */
  function escreverNaCaixa(texto: string) {
    setAntiga(null);
    ditar(texto);
  }

  function trocarModelo(m: api.Modelo) {
    if (m.motor === modelo?.motor && m.modelo === modelo.modelo) return;
    setEscolhido(m);
    // A memória da conversa mora na sessão, e a sessão tem um modelo só.
    if (!s.temSessao()) return;
    const perdidos = s.anexos.length > 0 ? " Os anexos ficaram na anterior." : "";
    s.encerrar();
    s.avisar({
      tipo: "aviso",
      texto: `Agora com ${m.modelo}. A próxima mensagem começa uma conversa nova.${perdidos}`,
    });
  }

  function trocarModo(m: api.Modo) {
    setModo(m);
    s.trocarModo(m);
  }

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
  if (!nome) return <Entrada aoEntrar={setNome} />;

  const momento = {
    pergunta: pendente?.pergunta?.categoria ?? null,
    problema: s.mensagens.at(-1)?.tipo === "erro",
    lembrou: s.lembrou, fechou: s.fechou, pendencias: pendencias(deAgora),
    falando, rodando: s.rodando, ferramenta: !!s.usando, dormindo,
  };
  const { texto: oQueFaz, conta } = fazendo(s);
  const local = modelo?.motor === "local";

  if (modoVoz) {
    const { dito, resposta, erro } = ultimoTurno(s.mensagens);
    return (
      <ModoVoz
        momento={momento}
        local={local}
        fazendo={oQueFaz}
        conta={conta}
        dito={dito}
        resposta={resposta}
        erro={erroInicial ?? erro}
        cartao={pendente && (
          <Balao key={pendente.pergunta!.id} m={pendente} modo={modo} aoFalar={falar} aoResponder={s.responder} />
        )}
        aoDizer={enviar}
        aoCalar={calar}
        aoParar={s.parar}
        aoSair={() => {
          calar();
          setModoVoz(false);
        }}
      />
    );
  }

  // O painel da direita: o plano andando, a contagem, ou os dois.
  const temPainel = (!antiga && !!s.plano) || !!tabela?.contagem.length;
  const painel = temPainel && (
    <PainelPlano
      conversa={antiga ? { plano: null, usando: null, andamento: null, rodando: false } : s}
      tabela={tabela} filtro={filtro} aoFiltrar={setFiltro}
      aoParar={!antiga && s.rodando && !pendente ? s.parar : undefined}
    />
  );
  const abas: Partial<Record<Aba, React.ReactNode>> = {
    ...(painel && { plano: painel }),
    ...(tabela && { tabela: <Tabela dados={tabela} filtro={filtro} aoFiltrar={setFiltro} /> }),
    ...(cortada && {
      tabela: <p className="aba-vazia">Esta conversa é de antes de eu guardar a tabela inteira. Peça de novo para montá-la.</p>,
    }),
    ...(tecnico && (antiga || s.mensagens.length > 0) && {
      terminal: <Terminal key={antiga?.sessao} linhas={antiga ? terminalDe(antiga.turnos) : s.terminal} />,
      mapa: <Mapa key={antiga?.sessao} turnos={antiga?.turnos ?? turnos} />,
    }),
  };

  return (
    <>
      {/* Só na chegada. Com a conversa aberta, a tela é de trabalho. */}
      <Ondas ativa={!erroInicial && !antiga && s.mensagens.length === 0} />
      {erroInicial ? (
        <TelaDeErro mensagem={erroInicial} />
      ) : (
        <div className="janela">
          <Barra
            saude={saude}
            nome={nome}
            rotinas={rotinas}
            conversas={conversas}
            atual={s.id}
            vendo={antiga?.sessao ?? s.id}
            tecnico={tecnico}
            vozPref={vozPref}
            falando={falando}
            aoAbrirAjustes={() => buscarSaude().catch(() => {})}
            aoTrocarNome={setNome}
            aoLimpar={limpar}
            aoVerConversa={verConversa}
            aoPedir={escreverNaCaixa}
            aoTrocarTecnico={setTecnico}
            aoTrocarVoz={setVozPref}
            aoFalar={falar}
          />
          <div className="centro">
            <div className="cima">
              {antiga && (
                <Antiga turnos={antiga.turnos} aoPedirDeNovo={escreverNaCaixa} aoVoltar={() => setAntiga(null)}>
                  {mensagensDe(antiga.turnos).map((m, i) => (
                    <Balao key={i} m={m} modo={modo} tecnico={tecnico} aoFalar={falar} aoResponder={s.responder} />
                  ))}
                </Antiga>
              )}
              {/* Escondida, e não desmontada: o que estava escrito na caixa fica. */}
              <Principal
                escondida={!!antiga}
                mensagens={s.mensagens}
                trilha={s.trilha}
                pergunta={pendente?.pergunta?.id ?? null}
                modo={modo}
                nome={nome}
                tecnico={tecnico}
                expressao={expressaoDe(momento)}
                aoResponder={s.responder}
                aoFalar={falar}
                presenca={
                  <Presenca
                    expressao={expressaoDe(momento)} trabalhando={s.rodando && !pendente} local={local}
                    fazendo={oQueFaz} conta={conta} pendencias={momento.pendencias}
                  />
                }
                caixa={
                  <Caixa
                    modelos={saude?.modelos ?? []}
                    modelo={modelo}
                    modo={modo}
                    rodando={s.rodando}
                    anexando={s.anexando}
                    anexos={s.anexos}
                    daConversa={s.daConversa}
                    aoAbrirModelos={() => buscarSaude().catch(() => {})}
                    aoTrocarModelo={trocarModelo}
                    aoTrocarModo={trocarModo}
                    soConversa={conversando}
                    aoTrocarConversa={setConversando}
                    aoEnviar={enviar}
                    aoComando={comando}
                    aoAnexar={s.anexar}
                    aoParar={s.parar}
                    aoEntrarNaVoz={(texto) => {
                      ditar(texto);
                      setModoVoz(true);
                    }}
                    ditado={ditado}
                  />
                }
              />
              {painel && <aside className="lateral" aria-label="Em que pé está">{painel}</aside>}
            </div>
            <Base abas={abas} aberta={aba} aoAbrir={setAba} nomeDoPlano={!antiga && s.plano ? "Plano" : "Contagem"} />
          </div>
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
  escondida,
  mensagens,
  expressao,
  pergunta,
  trilha,
  modo,
  nome,
  tecnico,
  aoResponder,
  aoFalar,
  presenca,
  caixa,
}: {
  escondida: boolean;
  mensagens: Mensagem[];
  expressao: Expressao;
  /** O id da pergunta que espera resposta, se houver uma. */
  pergunta: number | null;
  trilha: string[];
  modo: api.Modo;
  nome: string;
  /** Modo avançado: mostra o que é código. */
  tecnico: boolean;
  aoResponder: AoResponder;
  aoFalar: (t: string) => void;
  presenca: React.ReactNode;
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
    <main className={`principal ${vazio ? "hero" : ""}`} hidden={escondida}>
      {vazio ? (
        <Recepcao nome={nome} expressao={expressao} />
      ) : (
        <div className="conversa"><div className="mensagens">
          {mensagens.map((m, i) => (
            <Balao key={i} m={m} modo={modo} tecnico={tecnico} aoFalar={aoFalar} aoResponder={aoResponder} />
          ))}
          {tecnico && trilha.length > 0 && (
            // Ao vivo, linha por linha, até a resposta chegar. No perfil simples
            // quem conta isso é a frase ao lado do rosto.
            <ul className="trilha" aria-label="O que a iVE está fazendo">
              {trilha.map((linha, i) => (
                <li key={i} title={linha.trim()}>{linha.trim()}</li>
              ))}
            </ul>
          )}
          <div ref={fim} />
        </div></div>
      )}
      <div className="ancora sobe">
        {!vazio && presenca}
        {caixa}
      </div>
    </main>
  );
}

function Balao({
  m,
  modo,
  tecnico,
  aoFalar,
  aoResponder,
}: {
  m: Mensagem;
  modo: api.Modo;
  tecnico?: boolean;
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
        {tecnico && <span className="etiqueta">
          {m.meta.motor} · {m.meta.status} · {m.meta.passos} chamada(s) ·{" "}
          {m.meta.tokens_in}↑ {m.meta.tokens_out}↓
          {m.meta.cache_leitura > 0 && ` · ${m.meta.cache_leitura} do cache`}
          {m.meta.conversa && " · só conversa"}
        </span>}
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
      <p>A iVE não respondeu. Ligue o servidor dela e recarregue a página.</p>
      <pre>
        cd C:\Users\UP\OneDrive\Desktop\.IVE\project-ive{"\n"}
        .\.venv\Scripts\Activate.ps1{"\n"}
        uvicorn ive.servidor:app --host 127.0.0.1 --port 8010 --reload
      </pre>
      <p className="etiqueta">{mensagem}</p>
    </div>
  );
}
