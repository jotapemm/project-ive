/**
 * A tela da IVE: a barra, a conversa e a caixa.
 *
 * A conversa com o servidor mora no sessao.ts, que a ilha também usa. Aqui é
 * só a janela grande: o que ela mostra e o que cada botão faz.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import * as escolha from "./escolha";
import * as modos from "./modo";
import * as pessoa from "./pessoa";
import * as voz from "./voz";
import { Barra } from "./Barra";
import { Caixa } from "./Caixa";
import { casca } from "./casca";
import type { Expressao } from "./cara";
import type { Comando } from "./comandos";
import { pendenteDe, ultimoTurno, type Mensagem } from "./conversa";
import { Direto } from "./Direto";
import { expressaoDe } from "./expressao";
import { falaDaPergunta } from "./frases";
import { useDormindo, useFala, useGuardado } from "./ganchos";
import { subirMare } from "./mar";
import { Marca } from "./Marca";
import { modeloDaVez } from "./modelo";
import { ModoVoz } from "./ModoVoz";
import { Ondas } from "./Ondas";
import { CartaoPergunta, CartaoPlano } from "./Plano";
import { Presenca } from "./Presenca";
import { Recepcao } from "./Recepcao";
import { useSessao } from "./sessao";
import { Traco } from "./Traco";
import { Entrada } from "./Entrada";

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
  const [nome, setNome] = useGuardado(pessoa.CHAVE, pessoa.carregar, pessoa.guardar);
  const [vozPref, setVozPref] = useGuardado(voz.CHAVE, voz.carregar, voz.guardar);
  const { falando, falar, calar } = useFala(vozPref);
  const [modoVoz, setModoVoz] = useState(false);

  const s = useSessao({
    modelo,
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
  const [rascunho, setRascunho] = useState(lerPergunta);

  const buscarSaude = () => api.saude().then(setSaude);

  useEffect(() => {
    subirMare(); // a onda da chegada, junto com o conteúdo que sobe
    buscarSaude().catch((e) => setErroInicial(e.message));
  }, []);

  function enviar(texto: string) {
    setRascunho(""); // já foi: não pode voltar para a caixa depois da voz
    // Estava "não pronto" e a pessoa tentou assim mesmo: confere de novo.
    if (!modelo?.pronto) buscarSaude().catch(() => {});
    s.enviar(texto);
  }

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
    s.novo();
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
    fechou: s.fechou, falando, rodando: s.rodando, ferramenta: s.ferramenta, dormindo,
  };
  const local = modelo?.motor === "local";

  if (modoVoz) {
    const { dito, resposta, erro } = ultimoTurno(s.mensagens);
    return (
      <ModoVoz
        momento={momento}
        local={local}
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

  return (
    <>
      {/* Só na chegada. Com a conversa aberta, a tela é de trabalho. */}
      <Ondas ativa={!erroInicial && s.mensagens.length === 0} />
      {erroInicial ? (
        <TelaDeErro mensagem={erroInicial} />
      ) : (
        <div className="janela">
          <Barra
            saude={saude}
            nome={nome}
            atual={s.mensagens.find((m) => m.tipo === "voce")?.texto}
            vozPref={vozPref}
            aoTrocarNome={setNome}
            aoLimpar={limpar}
            aoTrocarVoz={setVozPref}
            aoFalar={falar}
          />
          <Principal
            mensagens={s.mensagens}
            expressao={expressaoDe(momento)}
            trabalhando={s.rodando && !pendente}
            pergunta={pendente?.pergunta?.id ?? null}
            local={local}
            trilha={s.trilha}
            modo={modo}
            nome={nome}
            aoResponder={s.responder}
            aoFalar={falar}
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
                aoEnviar={enviar}
                aoComando={comando}
                aoAnexar={s.anexar}
                aoParar={s.parar}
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
