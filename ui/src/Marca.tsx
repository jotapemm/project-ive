/**
 * A marca: "ive", com o pingo roxo.
 *
 * O pingo respira só na entrada (`viva`). Dentro do app quem tem vida é o
 * rosto, e uma animação sem fim custa processador o dia inteiro.
 *
 * As letras são desenho, e não fonte: nada para baixar da internet, e a
 * marca é igual em qualquer máquina. O pingo do "i" começa na mesma linha
 * do topo do "v", e é a única peça na cor de destaque.
 *
 * O "e" fica mais perto do "v" do que a régua mandaria. O "v" afina
 * embaixo e o "e" é redondo, então sobra ar entre os dois, e com a mesma
 * distância do "i" ele parecia solto.
 */

import "./marca.css";

export function Marca({ altura, viva = false }: { altura: number; viva?: boolean }) {
  return (
    <svg className={`marca ${viva ? "viva" : ""}`} viewBox="0 0 143 60" height={altura} role="img" aria-label="ive">
      <rect className="pingo" width="14" height="14" />
      <rect y="23" width="14" height="37" />
      <polygon points="24,0 39,0 53,40 67,0 82,0 60.5,60 45.5,60" />
      <path d="M136 30A23 23 0 1 0 130.6 44.8" fill="none" stroke="currentColor" strokeWidth="14" />
      <path d="M96 30H143" stroke="currentColor" strokeWidth="10" />
    </svg>
  );
}
