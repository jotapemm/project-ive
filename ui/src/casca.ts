/**
 * A ponte com o aplicativo de Windows (app/ponte.cjs).
 *
 * No navegador ela não existe, e `casca` é undefined: tudo o que depende do
 * app pergunta por ela antes.
 */

export type Ajustes = {
  /** A ilha está ligada? */
  ilha: boolean;
  /** Como o Electron escreve: "Control+Alt+I". */
  atalho: string;
  /** O Windows aceitou o atalho? Falso = outro programa já usa. */
  atalhoPronto: boolean;
};

export type Casca = {
  ilha: {
    /**
     * Vai passar a este tamanho. Devolve onde o desenho cai dentro da janela;
     * null = não está à vista. Zero por zero esconde.
     */
    tamanho(largura: number, altura: number): Promise<{ x: number; y: number } | null>;
    /** A animação acabou: o que sobrou em volta pode ser recortado. */
    assentar(): void;
    /** Receber o teclado, ou devolver a quem estava com ele. */
    focar(sim: boolean): void;
    /** Segue o mouse pela tela, até soltar. */
    arrastar(): void;
    soltar(): void;
    menu(): void;
    /** Está roxa, esperando pela pessoa? */
    vez(sim: boolean): void;
    /** Com o microfone aberto, o Esc cancela de qualquer programa. */
    ouvindo(sim: boolean): void;
  };
  janela: { mostrar(): void };
  ajustes: {
    ler(): Promise<Ajustes>;
    mudar(novo: Partial<Pick<Ajustes, "ilha" | "atalho">>): Promise<Ajustes>;
  };
  ao(nome: "atalho" | "cancelar", fazer: () => void): () => void;
  ao(nome: "foco", fazer: (janelaEmFoco: boolean) => void): () => void;
  ao(nome: "ajustes", fazer: (a: Ajustes) => void): () => void;
  ao(nome: "lugar", fazer: (onde: { x: number; y: number }) => void): () => void;
};

export const casca: Casca | undefined = (globalThis as { ive?: Casca }).ive;
