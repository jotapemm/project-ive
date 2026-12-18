/**
 * Uma frase grande no jeito da iPEX: a afirmação termina com o ponto roxo,
 * e a pergunta fica com a interrogação dela.
 */
export function Frase({ children }: { children: string }) {
  if (/[?!…]$/.test(children)) return <>{children}</>;
  const palavras = children.replace(/\.$/, "").split(" ");
  const fim = palavras.pop();
  // A última palavra e o ponto juntos: sozinho na linha de baixo, ele seria sujeira.
  return (
    <>
      {palavras.join(" ")}{" "}
      <span className="colado">{fim}<i className="ponto" aria-hidden /></span>
    </>
  );
}
