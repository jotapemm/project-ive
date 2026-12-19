/** Ícone de traço. Todos na mesma grade e espessura, para parecerem família. */
export function Traco({ d, className, tamanho = 16 }: { d: string; className?: string; tamanho?: number }) {
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
