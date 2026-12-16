/**
 * Passos de navegação da Bíblia, codificados na URL de /biblia
 * (ver useStepHistory). Modelo pedido pelo Rômulo (15/12/2026):
 * livro -> capítulo -> versículo -> leitura.
 *
 *   /biblia                                   lista de livros
 *   /biblia?book=gn                           capítulos de Gênesis
 *   /biblia?book=gn&chapter=1                 versículos do capítulo 1
 *   /biblia?book=gn&chapter=1&verse=3         leitura, descendo ao versículo 3
 *   /biblia?book=gn&chapter=1&verses=1,3-5    leitura com vários destacados
 *
 * Compatibilidade: link antigo só com ?book=&chapter= (sitemap,
 * compartilhados antes deste modelo) cai na lista de versículos do
 * capítulo, com "Ler o capítulo inteiro" em destaque — um toque abre
 * a leitura no versículo 1. Link com verse=/verses= continua abrindo
 * direto na leitura, descendo ao versículo.
 *
 * `book` é a abreviatura da API do livro (apiAbbrev); a página também
 * aceita a abreviatura de exibição ao ler a URL e normaliza ao semear.
 * A validação (livro existe, capítulo dentro do livro) é da página,
 * que conhece a lista de livros — aqui só a forma da URL.
 */

export type BibliaStep =
  | { kind: "books" }
  | { kind: "chapters"; book: string }
  | { kind: "verses"; book: string; chapter: number }
  | { kind: "reading"; book: string; chapter: number; verse: number; verses?: string };

export const booksStep = (): BibliaStep => ({ kind: "books" });

export const chaptersStep = (book: string): BibliaStep => ({ kind: "chapters", book });

export const versesStep = (book: string, chapter: number): BibliaStep => ({
  kind: "verses",
  book,
  chapter,
});

export const readingStep = (
  book: string,
  chapter: number,
  verse = 1,
  verses?: string,
): BibliaStep => ({
  kind: "reading",
  book,
  chapter,
  verse: Number.isInteger(verse) && verse > 0 ? verse : 1,
  ...(verses?.trim() ? { verses: verses.trim() } : {}),
});

export function parseBibliaStep(search: URLSearchParams): BibliaStep {
  const book = search.get("book")?.trim();
  if (!book) return booksStep();

  const chapter = Number(search.get("chapter"));
  if (!Number.isInteger(chapter) || chapter < 1) return chaptersStep(book);

  const versesParam = search.get("verses")?.trim() || undefined;
  const verse = Number(search.get("verse"));
  if (Number.isInteger(verse) && verse > 0) {
    return readingStep(book, chapter, verse, versesParam);
  }
  if (versesParam) {
    // Destaque múltiplo sem verse=: leitura descendo ao primeiro destacado.
    const parsed = parseVersesParam(versesParam);
    return readingStep(
      book,
      chapter,
      parsed.size > 0 ? Math.min(...parsed) : 1,
      versesParam,
    );
  }
  return versesStep(book, chapter);
}

export function serializeBibliaStep(step: BibliaStep): string {
  const params = new URLSearchParams();
  if (step.kind === "chapters") {
    params.set("book", step.book);
  } else if (step.kind === "verses") {
    params.set("book", step.book);
    params.set("chapter", String(step.chapter));
  } else if (step.kind === "reading") {
    params.set("book", step.book);
    params.set("chapter", String(step.chapter));
    params.set("verse", String(step.verse));
    if (step.verses) params.set("verses", step.verses);
  }
  return params.toString();
}

/**
 * Cadeia pai->filho para semear a pilha quando a pessoa cai direto num
 * passo fundo (link de versículo /v/, URL copiada, "continue lendo"):
 * livros -> capítulos -> versículos -> leitura. Assim o voltar anda
 * leitura -> versículos -> capítulos -> livros, um passo de cada vez,
 * e só então sai da Bíblia — nunca pula direto para a tela anterior.
 */
export function seedChainForBibliaStep(step: BibliaStep): BibliaStep[] {
  if (step.kind === "books") return [booksStep()];
  if (step.kind === "chapters") return [booksStep(), step];
  if (step.kind === "verses") return [booksStep(), chaptersStep(step.book), step];
  return [
    booksStep(),
    chaptersStep(step.book),
    versesStep(step.book, step.chapter),
    step,
  ];
}

/** "1,3-5" -> Set([1,3,4,5]); trechos inválidos são ignorados. */
export function parseVersesParam(verses: string | undefined): Set<number> {
  const parsed = new Set<number>();
  if (!verses) return parsed;
  for (const part of verses.split(",")) {
    const bits = part.split("-").map((n) => Number(n.trim()));
    const start = bits[0];
    if (!Number.isInteger(start) || start < 1) continue;
    if (Number.isInteger(bits[1]) && bits[1] < start) continue;
    const end = Number.isInteger(bits[1]) ? bits[1] : start;
    for (let i = start; i <= end; i++) parsed.add(i);
  }
  return parsed;
}
