/**
 * Passos de navegação da Bíblia, codificados na URL de /biblia
 * (ver useStepHistory):
 *
 *   /biblia                                   lista de livros
 *   /biblia?book=gn                           capítulos de Gênesis
 *   /biblia?book=gn&chapter=1                 leitura do capítulo
 *   /biblia?book=gn&chapter=1&verse=3         leitura com versículo destacado
 *   /biblia?book=gn&chapter=1&verses=1,3-5    leitura com vários destacados
 *
 * `book` é a abreviatura da API do livro (apiAbbrev); a página também
 * aceita a abreviatura de exibição ao ler a URL e normaliza ao semear.
 * A validação (livro existe, capítulo dentro do livro) é da página,
 * que conhece a lista de livros — aqui só a forma da URL.
 */

export type BibliaStep =
  | { kind: "books" }
  | { kind: "chapters"; book: string }
  | { kind: "chapter"; book: string; chapter: number; verse?: number; verses?: string };

export const booksStep = (): BibliaStep => ({ kind: "books" });

export const chaptersStep = (book: string): BibliaStep => ({ kind: "chapters", book });

export const chapterStep = (
  book: string,
  chapter: number,
  verse?: number,
  verses?: string,
): BibliaStep => ({
  kind: "chapter",
  book,
  chapter,
  ...(verse && verse > 0 ? { verse } : {}),
  ...(verses?.trim() ? { verses: verses.trim() } : {}),
});

export function parseBibliaStep(search: URLSearchParams): BibliaStep {
  const book = search.get("book")?.trim();
  if (!book) return booksStep();

  const chapter = Number(search.get("chapter"));
  if (!Number.isInteger(chapter) || chapter < 1) return chaptersStep(book);

  const verse = Number(search.get("verse"));
  return chapterStep(
    book,
    chapter,
    Number.isInteger(verse) && verse > 0 ? verse : undefined,
    search.get("verses")?.trim() || undefined,
  );
}

export function serializeBibliaStep(step: BibliaStep): string {
  const params = new URLSearchParams();
  if (step.kind === "chapters") {
    params.set("book", step.book);
  } else if (step.kind === "chapter") {
    params.set("book", step.book);
    params.set("chapter", String(step.chapter));
    if (step.verse) params.set("verse", String(step.verse));
    if (step.verses) params.set("verses", step.verses);
  }
  return params.toString();
}

/**
 * Cadeia pai->filho para semear a pilha quando a pessoa cai direto num
 * passo fundo (link de versículo /v/, URL copiada, "continue lendo"):
 * livros -> capítulos do livro -> leitura. Assim o primeiro voltar da
 * leitura cai nos capítulos, o próximo nos livros, e só então sai da
 * Bíblia — nunca pula direto para a tela anterior.
 */
export function seedChainForBibliaStep(step: BibliaStep): BibliaStep[] {
  if (step.kind === "books") return [booksStep()];
  if (step.kind === "chapters") return [booksStep(), step];
  return [booksStep(), chaptersStep(step.book), step];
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
