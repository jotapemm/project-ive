/**
 * A entrada: entrar na conta, ou criar uma.
 *
 * POR QUE ELA EXISTE
 *
 * O nome de quem usa tem que vir da CONTA, não de uma pergunta na tela do
 * modelo. Perguntar "como te chamo?" na primeira conversa fazia a IVE
 * parecer um brinquedo, e o nome não sobrevivia a trocar de navegador.
 *
 * O QUE AINDA NÃO EXISTE
 *
 * Google, Apple e e-mail têm a aparência final e avisam ao clicar que a
 * conta iPEX ainda não existe — igual à /entrar da landing. Enquanto isso a
 * pessoa entra dizendo o nome (`pessoa.ts`). Quando a conta existir, esse
 * trecho sai inteiro e o nome passa a vir do servidor.
 *
 * O LADO DIREITO
 *
 * Um buraco negro de verdade, resolvido na placa de vídeo (ver vazio.ts).
 * Ele é decoração e diz isso ao leitor de tela: `aria-hidden` no canvas,
 * e nada de conteúdo só visual deste lado.
 */

import { useState } from "react";
import { Marca } from "./Marca";
import { Vazio } from "./Vazio";
import "./entrada.css";

const AVISO = "Ainda não dá para entrar: a conta iPEX entra no ar em breve.";

export function Entrada({ aoEntrar }: { aoEntrar: (nome: string) => void }) {
  const [nome, setNome] = useState("");
  const [avisando, setAvisando] = useState(false);
  const aindaNao = () => setAvisando(true);
  const limpo = nome.trim();

  return (
    <div className="entrada">
      <section className="entrada-lado">
        <div className="entrada-miolo">
          <Marca altura={52} />
          <h1>Entre para começar</h1>
          <p className="entrada-linha">
            É da sua conta que a ive tira o seu nome — ela não vai precisar
            perguntar.
          </p>

          <div className="entrada-cartao">
            <button className="conta" aria-disabled="true" onClick={aindaNao}>
              <IconeGoogle />
              Continuar com o Google
            </button>
            <button className="conta" aria-disabled="true" onClick={aindaNao}>
              <IconeApple />
              Continuar com a Apple
            </button>

            <div className="entrada-ou"><span>ou</span></div>

            <form
              className="entrada-email"
              onSubmit={(e) => {
                e.preventDefault();
                aindaNao();
              }}
            >
              <input type="email" autoComplete="email" placeholder="Digite seu e-mail" aria-label="Seu e-mail" />
              <button className="conta forte" type="submit" aria-disabled="true">
                Continuar com e-mail
              </button>
            </form>

            <p className="entrada-aviso" role="status">{avisando ? AVISO : ""}</p>

            {/* Porta provisória: enquanto não há conta, o nome é o que deixa entrar. */}
            <div className="entrada-provisorio">
              <p>Por enquanto, só me diga como te chamo:</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (limpo) aoEntrar(limpo);
                }}
              >
                <input
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Seu nome"
                  aria-label="Seu nome"
                  maxLength={40}
                  autoFocus
                />
                <button type="submit" disabled={!limpo}>Entrar</button>
              </form>
            </div>

            <p className="entrada-rodape">
              Ao continuar, você declara estar ciente da Política de Privacidade
              da iPEX.
            </p>
          </div>
        </div>
      </section>

      <div className="entrada-divisor" aria-hidden="true" />

      <section className="entrada-ceu">
        <Vazio />
      </section>
    </div>
  );
}

/* --- marcas de terceiros ---------------------------------------------
 * Desenhadas em SVG e não baixadas: são dois ícones, e um pedido para
 * fora deixaria a entrada dependendo da internet para ficar inteira.
 */

function IconeGoogle() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M45 24c0-1.6-.1-2.7-.4-4H24v7.5h12c-.2 2-1.5 5-4.4 7l6.7 5.2C42.2 36 45 30.6 45 24z" />
      <path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.9-12.5-9.2l-7.1 5.5C8 41.1 15.4 46 24 46z" />
      <path fill="#FBBC05" d="M11.5 28.3A13.3 13.3 0 0 1 10.8 24c0-1.5.3-3 .7-4.3l-7.1-5.6A22 22 0 0 0 2 24c0 3.6.9 7 2.4 9.9z" />
      <path fill="#EA4335" d="M24 10.4c4.1 0 6.9 1.8 8.5 3.3l6.2-6C34.9 4.1 29.9 2 24 2 15.4 2 8 6.9 4.4 14.1l7.1 5.6C13.3 14.3 18.2 10.4 24 10.4z" />
    </svg>
  );
}

function IconeApple() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
      <path d="M16.4 12.8c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.1-.8-1.6 0-3.1.9-3.9 2.4-1.7 2.9-.4 7.2 1.2 9.5.8 1.1 1.8 2.4 3 2.4 1.2 0 1.7-.8 3.1-.8 1.4 0 1.8.8 3.1.7 1.3 0 2.1-1.2 2.9-2.3.9-1.3 1.3-2.6 1.3-2.7-.1 0-2.5-1-2.5-3.7zM14 5.6c.7-.8 1.1-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
    </svg>
  );
}
