/*
 * A espera. Pergunta à casca como vai o Python e troca para a interface
 * quando ele responde; se não deu, diz por quê e oferece tentar de novo.
 */
const $ = (id) => document.getElementById(id);
const DEMORA = 12_000; // a partir daqui, "Abrindo…" sozinho parece travado
const inicio = Date.now();

function desenhar({ fase, motivo }) {
  if (fase === "pronto") return location.replace("/");
  const falhou = fase === "falhou";
  $("falha").hidden = !falhou;
  $("abrindo").hidden = falhou;
  if (falhou) {
    if ($("motivo").textContent !== motivo) $("motivo").textContent = motivo;
  } else if (Date.now() - inicio > DEMORA) {
    $("abrindo").textContent = "Abrindo… A primeira vez do dia demora um pouco mais.";
  }
}

async function olhar() {
  desenhar(await (await fetch("/_app/estado")).json());
  setTimeout(olhar, 300);
}

$("tentar").onclick = () => fetch("/_app/tentar", { method: "POST" });
$("registro").onclick = () => fetch("/_app/registro", { method: "POST" });
olhar();
