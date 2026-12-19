/**
 * A ilha: a IVE por cima dos outros programas. Nasce no topo da tela, e a
 * pessoa a leva para onde quiser.
 *
 * É a mesma conversa da janela (sessao.ts), num resumo. O que a pessoa não
 * consegue LER aqui, ela não aprova aqui: plano grande abre a janela.
 *
 * O nome do arquivo é Faixa.tsx porque, no Windows, Ilha.tsx e ilha.tsx são
 * o mesmo arquivo.
 *
 * Duas coisas que parecem detalhe e não são:
 *   - ela nunca pega o teclado sozinha. Só quando a pessoa clica para
 *     escrever, ou aperta o atalho com uma pergunta aberta;
 *   - os botões de decidir nascem desligados por um instante. A pergunta
 *     aparece de repente onde alguém pode estar clicando.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { porExtenso } from "./atalho";
import type { Ajustes, Casca } from "./casca";
import { useElastico } from "./elastico";
import { cabeNaIlha, estacoes, fazendo, pendenteDe } from "./conversa";
import { criarEscuta } from "./escuta";
import * as escolha from "./escolha";
import { expressaoDe, tempo } from "./expressao";
import { ESTADO, falaDaPergunta } from "./frases";
import { useDormindo, useFala, useGuardado } from "./ganchos";
import { useGravacao } from "./microfone";
import { modeloDaVez } from "./modelo";
import * as modos from "./modo";
import * as pessoa from "./pessoa";
import * as soConversa from "./soConversa";
import { estadoPorExtenso, useCronometro } from "./Presenca";
import { Rosto } from "./Rosto";
import { useSessao } from "./sessao";
import { Traco } from "./Traco";
import { pendencias, tabelaDe } from "./dados.ts";
import { resumo, vistaDe } from "./vista";
import * as voz from "./voz";
import "./ilha.css";

const LAPIS = "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4";
const MICROFONE = "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3";
const JANELA = "M4 5h16v14H4zM4 9h16";
const FECHAR = "M6 6l12 12M18 6 6 18";
const SUBIR = "M12 19V5M6 11l6-6 6 6";

const APRESENTAR = 8000; // ms com o atalho escrito, ao abrir
const NA_TELA = { ive: 20_000, erro: 60_000 }; // ms com o resultado à vista
const ARMAR = 800; // ms até os botões de decidir valerem
const ARRASTAR = 4; // px de mouse até deixar de ser clique
const SAIR = 220; // ms com o mouse fora até ela se fechar: passar raspando não conta

export function Faixa({ casca }: { casca: Casca }) {
  const [saude, setSaude] = useState<api.Saude | null>(null);
  const [ajustes, setAjustes] = useState<Ajustes | null>(null);
  const [escolhido] = useGuardado(escolha.CHAVE, escolha.carregar, escolha.guardar);
  const [modo] = useGuardado(modos.CHAVE, modos.carregar, modos.guardar);
  const [conversando] = useGuardado(soConversa.CHAVE, soConversa.carregar, soConversa.guardar);
  const [nome] = useGuardado(pessoa.CHAVE, pessoa.carregar, pessoa.guardar);
  const [vozPref] = useGuardado(voz.CHAVE, voz.carregar, voz.guardar);
  const { falando, falar, calar } = useFala(vozPref);
  const modelo = modeloDaVez(saude, escolhido);

  const [emFoco, setEmFoco] = useState(false);
  const [perto, setPerto] = useState(false); // o mouse está em cima
  const [apresentando, setApresentando] = useState(true);
  const [escrevendo, setEscrevendo] = useState(false);
  const [rascunho, setRascunho] = useState("");
  const [visto, setVisto] = useState<unknown>(null);
  const [armado, setArmado] = useState(false);
  const porVoz = useRef(false); // perguntou falando: responde falando

  const s = useSessao({
    modelo,
    soConversa: conversando,
    aoPerguntar: (p) => porVoz.current && falar(falaDaPergunta(p.categoria, p.plano?.entendimento)),
    aoConcluir: (texto) => (porVoz.current || vozPref.auto) && falar(texto),
  });

  function mandar(texto: string, falado: boolean) {
    if (!texto.trim()) return;
    porVoz.current = falado;
    calar();
    s.enviar(texto);
  }

  /* --- o microfone ------------------------------------------------------ */

  const escuta = useRef(criarEscuta());
  const mic = useGravacao(
    (texto) => mandar(texto, true),
    (rms) => {
      const r = escuta.current(rms, performance.now());
      if (r === "acabou") mic.parar();
      if (r === "nada") mic.cancelar();
    },
  );
  function ouvir() {
    calar(); // senão o microfone grava a própria IVE
    escuta.current = criarEscuta();
    mic.comecar();
  }
  const ouvindo = mic.estado === "gravando";
  useEffect(() => casca.ilha.ouvindo(ouvindo), [casca, ouvindo]);

  /* --- em que pé está ---------------------------------------------------- */

  const pergunta = pendenteDe(s.mensagens)?.pergunta;
  const ultima = s.mensagens.at(-1);
  const novidade = !s.rodando && s.mensagens.length > s.deAntes && ultima !== visto
    && (ultima?.tipo === "ive" || ultima?.tipo === "erro") ? ultima : null;
  const vista = vistaDe({
    nome, emFoco, mic: mic.estado, escrevendo, pergunta: !!pergunta, rodando: s.rodando,
    novidade: novidade?.tipo ?? null,
  });
  const dormindo = useDormindo(s.rodando || ouvindo);
  const agora = fazendo(s);
  const faltam = s.dados ? pendencias(tabelaDe(s.dados.nome, s.dados.resultado)) : 0;
  const expressao = expressaoDe({
    ouvindo, pergunta: pergunta?.categoria ?? null, problema: novidade?.tipo === "erro",
    lembrou: s.lembrou, fechou: s.fechou, pendencias: faltam, falando, rodando: s.rodando || mic.estado === "ouvindo",
    ferramenta: !!s.usando, dormindo,
  });
  const trabalhando = s.rodando && !pergunta;
  const segundos = useCronometro(trabalhando);
  const teclas = ajustes?.atalhoPronto ? porExtenso(ajustes.atalho) : "";

  // Viu na janela, não precisa ver de novo aqui.
  useEffect(() => {
    if (!novidade) return;
    if (emFoco) return setVisto(novidade);
    const id = setTimeout(() => setVisto(novidade), NA_TELA[novidade.tipo]);
    return () => clearTimeout(id);
  }, [novidade, emFoco]);

  useEffect(() => {
    setArmado(false);
    if (vista !== "vez") return;
    const id = setTimeout(() => setArmado(true), ARMAR);
    return () => clearTimeout(id);
  }, [vista, pergunta?.id]);

  // O microfone não abriu, ou não deu para entender: diz, e segue.
  const [queixa, setQueixa] = useState<string | null>(null);
  useEffect(() => {
    setQueixa(mic.erro);
    if (!mic.erro) return;
    const id = setTimeout(() => setQueixa(null), 5000);
    return () => clearTimeout(id);
  }, [mic.erro]);

  /* --- a casca ----------------------------------------------------------- */

  useEffect(() => {
    api.saude().then(setSaude).catch(() => {});
    casca.ajustes.ler().then(setAjustes);
    const id = setTimeout(() => setApresentando(false), APRESENTAR);
    return () => clearTimeout(id);
  }, [casca]);

  const decidir = useRef<HTMLDivElement>(null);
  // O atalho pediu o teclado, e os botões ainda estavam desligados.
  const querTeclado = useRef(false);
  const focarNoNao = () => decidir.current?.querySelector("button")?.focus();
  useEffect(() => {
    if (armado && querTeclado.current) focarNoNao();
    if (armado || vista !== "vez") querTeclado.current = false;
  }, [armado, vista]);
  const atalho = useRef(() => {});
  atalho.current = () => {
    if (ouvindo) return mic.parar();
    if (pergunta) {
      if (!cabeNaIlha(pergunta)) return casca.janela.mostrar();
      // O foco cai no "Não": aprovar pede um gesto a mais.
      casca.ilha.focar(true);
      if (armado) focarNoNao();
      else querTeclado.current = true;
      return;
    }
    if (!s.rodando && mic.estado === "parado") ouvir();
  };
  useEffect(() => {
    const largar = [
      casca.ao("atalho", () => atalho.current()),
      casca.ao("cancelar", () => mic.cancelar()),
      casca.ao("foco", setEmFoco),
      casca.ao("ajustes", setAjustes),
    ];
    return () => largar.forEach((f) => f());
  }, [casca, mic.cancelar]);

  // O mouse entrou: abre na hora. Saiu: espera um pouco, porque ela mesma
  // muda de tamanho debaixo dele.
  const saindo = useRef(0);
  function passar(dentro: boolean) {
    clearTimeout(saindo.current);
    if (dentro) setPerto(true);
    else if (puxada.current) return; // o mouse corre na frente dela, arrastando
    else saindo.current = window.setTimeout(() => setPerto(false), SAIR);
  }

  // O que está escrito nela, em uma palavra: mudou, ela cresce ou encolhe.
  const dica = vista === "quieta" && !perto && apresentando && !!teclas && !emFoco;
  const cena = vista !== "quieta" ? vista : queixa ? "queixa" : perto ? "perto" : dica ? "dica" : "quieta";
  const { pilula, miolo, conteudo, sombra } = useElastico(casca, cena, vista !== "nada");

  /* --- escrever ---------------------------------------------------------- */

  const campo = useRef<HTMLInputElement>(null);
  function escrever() {
    setEscrevendo(true);
    casca.ilha.focar(true);
  }
  function largar() {
    setEscrevendo(false);
    casca.ilha.focar(false);
  }
  useEffect(() => {
    if (vista === "escrevendo") campo.current?.focus();
  }, [vista]);
  useEffect(() => {
    const saiu = () => setEscrevendo(false); // o rascunho fica
    window.addEventListener("blur", saiu);
    return () => window.removeEventListener("blur", saiu);
  }, []);

  /* --- arrastar ----------------------------------------------------------- */

  const puxada = useRef<{ x: number; y: number; andando: boolean } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  function soltar() {
    if (puxada.current?.andando) casca.ilha.soltar();
    puxada.current = null;
    setArrastando(false);
    passar(!!pilula.current?.matches(":hover"));
  }
  // Só o começo é na ilha. O resto se ouve na janela inteira: encostada na
  // borda, ela para e o mouse segue, e soltar fora dela também é soltar.
  const puxar = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("button, input")) return;
    puxada.current = { x: e.screenX, y: e.screenY, andando: false };
  };
  const ouvirMouse = useRef((_: PointerEvent) => {});
  ouvirMouse.current = (e) => {
    const p = puxada.current;
    if (!p) return;
    if (e.type !== "pointermove" || e.buttons === 0) return soltar();
    if (p.andando || Math.hypot(e.screenX - p.x, e.screenY - p.y) < ARRASTAR) return;
    p.andando = true;
    setArrastando(true);
    casca.ilha.arrastar();
  };
  useEffect(() => {
    const ouvir = (e: PointerEvent) => ouvirMouse.current(e);
    const sinais = ["pointermove", "pointerup", "pointercancel"] as const;
    sinais.forEach((n) => window.addEventListener(n, ouvir));
    return () => sinais.forEach((n) => window.removeEventListener(n, ouvir));
  }, []);

  const abrir = (
    <button className="icone" onClick={() => casca.janela.mostrar()} aria-label="Abrir a janela da iVE" title="Abrir a janela">
      <Traco d={JANELA} />
    </button>
  );
  const responder = (sim: boolean) => {
    casca.ilha.focar(false);
    s.responder(pergunta!.id, sim, sim ? modo : undefined);
  };

  return (
    <div
      ref={pilula}
      className={`ilha ${vista} ${arrastando ? "arrastando" : ""}`}
      onPointerEnter={() => passar(true)}
      onPointerLeave={() => passar(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        casca.ilha.menu();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") largar();
      }}
      onPointerDown={puxar}
    >
      {/* O que acabou de sair de cena, sumindo. Quem põe e tira é o elastico.ts. */}
      <div className="sombra" ref={sombra} aria-hidden />
      <div className="miolo" ref={miolo}>
        <Rosto expressao={expressao} tamanho={vista === "ouvindo" ? 52 : 34} volume={mic.nivel} />
        <div className="conteudo" ref={conteudo} key={cena}>
          {vista === "quieta" && queixa && <p className="situacao" role="alert">{queixa}</p>}
          {cena === "dica" && <p>{teclas} para falar</p>}
          {vista === "quieta" && !queixa && perto && (
            <>
              <button className="icone" onClick={ouvir} aria-label="Falar com a iVE" title={teclas ? `Falar (${teclas})` : "Falar"}>
                <Traco d={MICROFONE} />
              </button>
              <button className="icone" onClick={escrever} aria-label="Escrever para a iVE" title="Escrever">
                <Traco d={LAPIS} />
              </button>
              {abrir}
            </>
          )}

          {vista === "escrevendo" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!rascunho.trim()) return;
                mandar(rascunho, false);
                setRascunho("");
                largar();
              }}
            >
              <input
                ref={campo}
                value={rascunho}
                onChange={(e) => setRascunho(e.target.value)}
                placeholder="O que eu resolvo para você?"
                aria-label="Pedido para a iVE"
                maxLength={2000}
              />
              <button className="icone cheio" disabled={!rascunho.trim()} aria-label="Enviar" title="Enviar">
                <Traco d={SUBIR} />
              </button>
            </form>
          )}

          {vista === "ouvindo" && (
            <>
              <p role="status"><b>Ouvindo</b>{teclas && <small>{teclas} quando acabar</small>}</p>
              <button onClick={mic.cancelar}>Cancelar</button>
            </>
          )}

          {vista === "entendendo" && <p role="status"><b>Entendendo</b></p>}

          {vista === "trabalhando" && (
            <>
              <Estacoes s={s} />
              <p role="status" className="frase">
                {estadoPorExtenso(expressao, { segundos, local: modelo?.motor === "local", fazendo: agora.texto })}
              </p>
              {s.andamento && <span className="conta">{s.andamento.feitos}/{s.andamento.total}</span>}
              {segundos >= 3 && <time aria-hidden>{tempo(segundos)}</time>}
              <button onClick={s.parar}>Parar</button>
            </>
          )}

          {vista === "vez" && pergunta && (
            <Pergunta pergunta={pergunta} armado={armado} aoVer={() => casca.janela.mostrar()}
              aoResponder={responder} botoes={decidir} />
          )}

          {(vista === "fechou" || vista === "problema") && novidade && (
            <>
              <p role="status" className={`frase ${vista === "problema" ? "situacao problema" : ""}`}>
                {resumo((novidade as { texto: string }).texto) || ESTADO.feliz}
              </p>
              <button onClick={() => casca.janela.mostrar()}>Abrir</button>
              <button className="icone" onClick={() => setVisto(novidade)} aria-label="Dispensar" title="Dispensar">
                <Traco d={FECHAR} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** O plano aprovado, um quadradinho por passo. */
function Estacoes({ s }: { s: Parameters<typeof estacoes>[0] }) {
  const linha = estacoes(s);
  if (!linha.length) return null;
  const feitos = linha.filter((e) => e === "feito").length;
  return (
    <span className="estacoes" role="img" aria-label={`${feitos} de ${linha.length} passos feitos`}>
      {linha.map((e, i) => <i key={i} className={e} />)}
    </span>
  );
}

function Pergunta({ pergunta: p, armado, aoVer, aoResponder, botoes }: {
  pergunta: api.Pergunta;
  armado: boolean;
  aoVer: () => void;
  aoResponder: (sim: boolean) => void;
  botoes: React.RefObject<HTMLDivElement | null>;
}) {
  const cabe = cabeNaIlha(p);
  const passos = p.plano?.passos ?? [];
  const frase = p.categoria === "plano"
    ? cabe ? p.plano!.entendimento : passos.length ? `Montei um plano com ${passos.length} passos` : "Olha o que eu entendi"
    : p.categoria === "fora_do_plano" ? ESTADO.seria
    : p.passo ? `Passo ${p.passo.numero}: ${p.passo.descricao}` : "Posso fazer isto?";

  return (
    <div className="pergunta" role="alertdialog" aria-label="A iVE espera a sua resposta">
      <p>{frase}</p>
      {cabe && p.categoria === "plano" && (
        <ol>{passos.map((x) => <li key={x.numero}>{x.descricao}</li>)}</ol>
      )}
      {cabe && p.categoria === "mundo" && <code>{p.resumo}</code>}
      <div ref={botoes}>
        {(cabe || p.categoria === "fora_do_plano") && (
          <button disabled={!armado} onClick={() => aoResponder(false)}>Não</button>
        )}
        {cabe && <button className="cheio" disabled={!armado} onClick={() => aoResponder(true)}>Sim</button>}
        <button className={cabe ? "quieto" : "cheio"} onClick={aoVer}>
          {p.categoria === "plano" ? "Ver o plano" : "Ver na janela"}
        </button>
      </div>
    </div>
  );
}
