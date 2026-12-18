/**
 * A caixa onde se fala com a IVE.
 *
 * Da esquerda para a direita, embaixo: o "+" (anexar, comandos e o modo),
 * o modo escolhido escrito ao lado, o modelo, a voz e o enviar.
 *
 * Enquanto a IVE trabalha a caixa trava, menos o modo: é nessa hora que o
 * plano espera resposta, e é quando faz sentido decidir como aprovar.
 */

import { useEffect, useId, useRef, useState } from "react";
import * as api from "./api";
import { ACEITOS, escolherDaPasta, MAXIMO } from "./anexos";
import { arquivosPara, comandosPara, lerComando, type Comando } from "./comandos";
import { Menu } from "./Menu";
import { soltarOnda } from "./mar";
import { MODOS } from "./Plano";
import "./caixa.css";

/** Ícone de traço. Todos na mesma grade e espessura, para parecerem família. */
function Traco({ d, className }: { d: string; className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const MAIS = "M12 5v14M5 12h14";
const CLIPE = "M21.4 11 12.2 20.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.9l8.4-8.4";
const PASTA = "M3 19V6a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z";
const BARRA = "M15 4 9 20";
const CERTO = "M5 12.5 10 17 19 7";
const SETA = "M7 10l5 5 5-5";
const ONDA_DE_VOZ = "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4";
const SUBIR = "M12 19V5M6 11l6-6 6 6";

/** Quantos arquivos cabem na lista de sugestões. */
const NA_LISTA = 8;

const AJUDA_CONVERSA = "Responde, explica e interpreta conversas, sem mexer em nada";

const n = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;

export function Caixa({
  modelos,
  modelo,
  modo,
  rodando,
  anexando,
  anexos,
  daConversa,
  aoAbrirModelos,
  aoTrocarModelo,
  aoTrocarModo,
  soConversa,
  aoTrocarConversa,
  aoEnviar,
  aoComando,
  aoAnexar,
  aoParar,
  aoEntrarNaVoz,
  inicial = "",
}: {
  modelos: api.Modelo[];
  modelo: api.Modelo | null;
  modo: api.Modo;
  rodando: boolean;
  anexando: boolean;
  /** Os nomes que ainda vão junto da próxima mensagem. */
  anexos: string[];
  /** Os caminhos de tudo que já foi anexado nesta conversa. */
  daConversa: string[];
  aoAbrirModelos: () => void;
  aoTrocarModelo: (m: api.Modelo) => void;
  aoTrocarModo: (m: api.Modo) => void;
  /** Ligado: a IVE responde e interpreta, sem ferramenta nenhuma. */
  soConversa: boolean;
  aoTrocarConversa: (ligado: boolean) => void;
  aoEnviar: (t: string) => void;
  aoComando: (c: Comando, argumento: string) => void;
  /** Devolve quantos chegaram ao servidor. */
  aoAnexar: (arquivos: File[]) => Promise<number>;
  aoParar: () => void;
  aoEntrarNaVoz: (rascunho: string) => void;
  /** O que já vem escrito: a pergunta da landing, ou o rascunho de antes da voz. */
  inicial?: string;
}) {
  const [texto, setTexto] = useState(inicial);
  const [menu, setMenu] = useState<"mais" | "modelo" | null>(null);
  const [recado, setRecado] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const botaoMais = useRef<HTMLButtonElement>(null);
  const botaoModelo = useRef<HTMLButtonElement>(null);
  // Os <input type="file"> ficam escondidos: quem a pessoa vê é o menu, que
  // só "clica" neles por ela.
  const seletor = useRef<HTMLInputElement>(null);
  const seletorPasta = useRef<HTMLInputElement>(null);

  /*
   * Chegou da landing: põe o cursor no fim do texto, pronto pra continuar
   * escrevendo ou só apertar enter. Sem o `setSelectionRange` o Chrome
   * deixa o cursor no começo da frase, o que é o oposto do esperado.
   */
  useEffect(() => {
    if (!inicial) return;
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(inicial.length, inicial.length);
  }, [inicial]);

  // O recado fala dos anexos: quando eles vão embora (enviou, conversa nova,
  // outro modelo), ele vai junto.
  useEffect(() => {
    if (anexos.length === 0) setRecado("");
  }, [anexos.length]);

  /* --- comandos de barra --------------------------------------------- */

  const lista = useId();
  const [marcado, setMarcado] = useState(0);
  const [listaFechada, setListaFechada] = useState(false);
  const [arquivos, setArquivos] = useState<string[] | null>(null);

  const lido = lerComando(texto);
  // "/ler " com o espaço: agora falta dizer qual arquivo.
  const pedeArquivo = lido?.comando.extensoes && /\s/.test(texto.trimStart()) ? lido : null;
  const qual = pedeArquivo?.comando.nome;

  useEffect(() => {
    if (!qual) return;
    api
      .chamarFerramenta("listar_arquivos", {})
      .then((r) => setArquivos((r as { arquivos: { nome: string }[] }).arquivos.map((a) => a.nome)))
      .catch(() => setArquivos([]));
  }, [qual, daConversa]);

  const achados = pedeArquivo
    ? arquivosPara(pedeArquivo.comando, pedeArquivo.argumento, arquivos ?? [], daConversa)
    : [];

  const opcoes = listaFechada || rodando
    ? []
    : pedeArquivo
      ? achados.slice(0, NA_LISTA).map((a) => ({
          titulo: a,
          ajuda: "",
          completo: `/${pedeArquivo.comando.nome} ${a}`,
          escolher: () => rodar(pedeArquivo.comando, a),
        }))
      : comandosPara(texto).map((c) => ({
          titulo: `/${c.nome}`,
          ajuda: c.ajuda,
          completo: `/${c.nome}${c.extensoes ? " " : ""}`,
          escolher: () => (c.extensoes ? escrever(`/${c.nome} `) : rodar(c, "")),
        }));
  const semArquivo =
    !!pedeArquivo && !pedeArquivo.argumento && arquivos !== null && !listaFechada && opcoes.length === 0;

  function escrever(t: string) {
    setTexto(t);
    setMarcado(0);
    setListaFechada(false);
    area.current?.focus();
  }

  function rodar(c: Comando, argumento: string) {
    setTexto("");
    setRecado("");
    aoComando(c, argumento);
  }

  /* --- enviar e anexar ------------------------------------------------ */

  function mandar() {
    if (!texto.trim() || rodando || anexando) return;
    if (lido?.comando.extensoes) {
      if (lido.argumento) rodar(lido.comando, lido.argumento);
      else escrever(`/${lido.comando.nome} `);
      return;
    }
    // "/novo isto e aquilo" não é o comando: rodar jogaria o texto fora.
    if (lido && !lido.argumento) return rodar(lido.comando, "");
    aoEnviar(texto);
    setTexto("");
    setRecado("");
  }

  async function anexarPasta(escolhidos: File[]) {
    const { vao, fora, sobraram } = escolherDaPasta(
      escolhidos, daConversa.map((c) => c.split("/").pop()!));
    setRecado("");
    const foram = vao.length && await aoAnexar(vao.map(({ arquivo, nome }) =>
      nome === arquivo.name ? arquivo : new File([arquivo], nome, { type: arquivo.type })));
    if (vao.length && !foram) return; // o erro já está na conversa
    const partes = [
      foram
        ? `${n(foram, "arquivo", "arquivos")} da pasta.`
        : "Não achei nada que eu leia nessa pasta.",
    ];
    if (fora) partes.push(`${n(fora, "ficou", "ficaram")} de fora: eu leio Excel, CSV, PDF e texto.`);
    if (sobraram) partes.push(`${n(sobraram, "passou", "passaram")} do limite de ${MAXIMO} por vez.`);
    setRecado(partes.join(" "));
  }

  /** Um anel no fundo, mais ou menos onde a letra caiu. Exatidão não faz falta. */
  function anel(el: HTMLTextAreaElement) {
    const r = el.getBoundingClientRect();
    soltarOnda(r.left + ((el.selectionStart * 7) % Math.max(r.width, 1)), r.top + r.height / 2);
  }

  const fecharMenu = (volta: React.RefObject<HTMLButtonElement | null>) => (voltar: boolean) => {
    setMenu(null);
    if (voltar) volta.current?.focus();
  };

  /** Faz e fecha, com o foco de volta no botão que abriu. */
  const escolher = (volta: React.RefObject<HTMLButtonElement | null>, fazer: () => void) => () => {
    fecharMenu(volta)(true);
    fazer();
  };

  const aviso = anexando ? "Anexando…" : recado || (modelo && !modelo.pronto ? modelo.motivo : "");

  return (
    <div className="caixa" data-calma>
      {(opcoes.length > 0 || semArquivo) && (
        <div className="comandos" id={lista} role="listbox" aria-label="Comandos">
          {opcoes.map((o, i) => (
            <div
              key={o.titulo}
              id={`${lista}-${i}`}
              role="option"
              aria-selected={i === marcado}
              // mousedown, e não click: o click tiraria o cursor da caixa antes.
              onMouseDown={(e) => {
                e.preventDefault();
                o.escolher();
              }}
              onMouseMove={() => setMarcado(i)}
            >
              <b>{o.titulo}</b>
              <span>{o.ajuda}</span>
            </div>
          ))}
          {opcoes.length > 0 && achados.length > NA_LISTA && (
            <p>E mais {achados.length - NA_LISTA}. Digite parte do nome para achar.</p>
          )}
          {semArquivo && <p>Nenhum arquivo desse tipo ainda. Anexe pelo botão de mais.</p>}
        </div>
      )}

      {anexos.length > 0 && (
        <div className="anexos" aria-label="Arquivos anexados">
          {anexos.map((nome) => (
            <span key={nome} className="anexo" title={nome}>
              {nome}
            </span>
          ))}
        </div>
      )}

      <textarea
        ref={area}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setMarcado(0);
          setListaFechada(false);
          anel(e.target);
        }}
        onKeyDown={(e) => {
          if (opcoes.length > 0) {
            const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (passo) {
              e.preventDefault();
              setMarcado((m) => (m + passo + opcoes.length) % opcoes.length);
              return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              opcoes[marcado]?.escolher();
              return;
            }
            // Tab só completa: rodar "/novo" sem querer apagaria a conversa.
            const { completo } = opcoes[marcado] ?? {};
            if (e.key === "Tab" && !e.shiftKey && completo && completo !== texto) {
              e.preventDefault();
              escrever(completo);
              return;
            }
            if (e.key === "Escape") {
              setListaFechada(true);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            mandar();
          }
        }}
        placeholder="Escreva o que precisa, ou / para os comandos"
        aria-label="Mensagem para a IVE"
        aria-autocomplete="list"
        aria-controls={opcoes.length > 0 ? lista : undefined}
        aria-activedescendant={opcoes.length > 0 ? `${lista}-${marcado}` : undefined}
        rows={1}
        disabled={rodando}
      />

      <p className="recado" role="status">{aviso}</p>

      <div className="pe">
        <div className="com-menu">
          <button
            ref={botaoMais}
            className={`botao mais ${menu === "mais" ? "aberto" : ""}`}
            onClick={() => setMenu(menu === "mais" ? null : "mais")}
            aria-haspopup="menu"
            aria-expanded={menu === "mais"}
            aria-label="Anexar, comandos e modo"
            title="Anexar, comandos e modo"
          >
            <Traco d={MAIS} />
          </button>
          <button
            className="modo"
            onClick={() => setMenu(menu === "mais" ? null : "mais")}
            aria-label={`Modo: ${soConversa ? "Só conversa" : MODOS[modo].nome}. Trocar`}
            title={soConversa ? AJUDA_CONVERSA : MODOS[modo].ajuda}
          >
            {soConversa ? "Só conversa" : MODOS[modo].nome}
          </button>

          {menu === "mais" && (
            <Menu rotulo="Anexar, comandos e modo" lado="esquerda" aoFechar={fecharMenu(botaoMais)}>
              <button role="menuitem" disabled={rodando || anexando}
                onClick={escolher(botaoMais, () => seletor.current?.click())}>
                <Traco d={CLIPE} />
                <span>Anexar arquivo</span>
              </button>
              <button role="menuitem" disabled={rodando || anexando}
                onClick={escolher(botaoMais, () => seletorPasta.current?.click())}>
                <Traco d={PASTA} />
                <span>Anexar pasta</span>
              </button>
              <button role="menuitem" disabled={rodando || !!texto.trim()}
                onClick={() => {
                  setMenu(null);
                  escrever("/");
                }}>
                <Traco d={BARRA} />
                <span>
                  Comandos
                  {texto.trim() && !rodando && <small>Com a caixa vazia, ou digite /</small>}
                </span>
              </button>
              <div role="group" aria-label="Modo" className="grupo">
                {(Object.keys(MODOS) as api.Modo[]).map((m) => (
                  <button key={m} role="menuitemradio" aria-checked={m === modo}
                    onClick={escolher(botaoMais, () => aoTrocarModo(m))}>
                    <Traco d={CERTO} className="certo" />
                    <span>
                      {MODOS[m].nome}
                      <small>{MODOS[m].ajuda}</small>
                    </span>
                  </button>
                ))}
              </div>
              <div role="group" aria-label="Conversa" className="grupo">
                <button role="menuitemcheckbox" aria-checked={soConversa}
                  onClick={escolher(botaoMais, () => aoTrocarConversa(!soConversa))}>
                  <Traco d={CERTO} className="certo" />
                  <span>
                    Só conversa
                    <small>{AJUDA_CONVERSA}</small>
                  </span>
                </button>
              </div>
            </Menu>
          )}

          <input ref={seletor} type="file" accept={ACEITOS.join()} multiple hidden
            onChange={(e) => {
              const escolhidos = Array.from(e.target.files ?? []);
              e.target.value = ""; // deixa escolher o mesmo arquivo de novo
              setRecado("");
              if (escolhidos.length) aoAnexar(escolhidos);
            }}
          />
          {/* O React não conhece `webkitdirectory` nos tipos, mas repassa. */}
          <input ref={seletorPasta} type="file" hidden {...{ webkitdirectory: "" }}
            onChange={(e) => {
              const escolhidos = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (escolhidos.length) anexarPasta(escolhidos);
            }}
          />
        </div>

        <div className="controles">
          <div className="com-menu">
            <button
              ref={botaoModelo}
              className="modelo"
              onClick={() => {
                if (menu !== "modelo") aoAbrirModelos();
                setMenu(menu === "modelo" ? null : "modelo");
              }}
              disabled={rodando || anexando || modelos.length === 0}
              aria-haspopup="menu"
              aria-expanded={menu === "modelo"}
              aria-label={`Modelo: ${modelo?.modelo ?? "nenhum"}. Trocar`}
            >
              <span>{modelo?.modelo ?? "conectando…"}</span>
              <Traco d={SETA} />
            </button>
            {menu === "modelo" && (
              <Menu rotulo="Modelo" lado="direita" aoFechar={fecharMenu(botaoModelo)}>
                {modelos.map((m) => (
                  <button key={`${m.motor}/${m.modelo}`} role="menuitemradio"
                    aria-checked={m === modelo} disabled={!m.pronto}
                    onClick={escolher(botaoModelo, () => aoTrocarModelo(m))}>
                    <Traco d={CERTO} className="certo" />
                    <span>
                      {m.modelo}
                      <small>
                        {!m.pronto
                          ? m.motivo
                          : m.motor === "local"
                            ? "Neste computador, sem custo"
                            : "Na internet, pago por uso"}
                      </small>
                    </span>
                  </button>
                ))}
              </Menu>
            )}
          </div>

          {/* Troca a conversa de texto pela de voz. O push-to-talk mora
              lá dentro — aqui é só o interruptor. */}
          <button className="botao" onClick={() => aoEntrarNaVoz(texto)} disabled={rodando || anexando}
            title="Conversa por voz" aria-label="Conversa por voz">
            <Traco d={ONDA_DE_VOZ} />
          </button>
          {/* Enquanto a IVE trabalha, o enviar vira o freio. O PARAR nega
              a pergunta pendente e segura o Excel no meio do lote. */}
          {rodando ? (
            <button className="botao enviar parar" onClick={aoParar} title="Parar a IVE"
              aria-label="Parar a IVE">
              <span className="quadrado" />
            </button>
          ) : (
            <button className="botao enviar" onClick={mandar} disabled={!texto.trim() || anexando}
              title="Enviar" aria-label="Enviar">
              <Traco d={SUBIR} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
