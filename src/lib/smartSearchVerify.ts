import { bibleBooks, type BibleBook } from "@/data/bible";

/**
 * Busca inteligente conferida na Bíblia real (auditoria 26/12/2026, item 4).
 * A IA sugere referência + explicação; o texto exibido vem SEMPRE da Bíblia
 * do app (versão que a pessoa está lendo), nunca da IA. Referência que não
 * existe é descartada — versículo inventado não aparece.
 */

export interface SmartVerse {
  ref: string;
  text: string;
  explanation: string;
  bookAbbrev: string;
  chapter: number;
  verse: number;
}

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9:]+/g, " ")
    .trim();

const bookByAlias = new Map<string, BibleBook>();
for (const book of bibleBooks) {
  bookByAlias.set(normalize(book.name), book);
  bookByAlias.set(normalize(book.abbrev), book);
  bookByAlias.set(normalize(book.apiAbbrev), book);
}
for (const [alias, apiAbbrev] of Object.entries({
  salmo: "sl",
  "cantico dos canticos": "ct",
  "atos dos apostolos": "at",
})) {
  const book = bibleBooks.find((b) => b.apiAbbrev === apiAbbrev);
  if (book) bookByAlias.set(alias, book);
}

export interface ParsedSmartRef {
  book: BibleBook;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

/** "Filipenses 4:6-7", "Sl 23:1", "1Coríntios 13:4" -> referência ou null. */
export function parseSmartRef(ref: string): ParsedSmartRef | null {
  if (typeof ref !== "string") return null;
  const m = normalize(ref)
    .replace(/^([123])([a-z])/, "$1 $2")
    .match(/^((?:[123] )?[a-z ]+?) (\d{1,3}):(\d{1,3})(?: (\d{1,3}))?$/);
  if (!m) return null;
  const book =
    bookByAlias.get(m[1].trim()) ?? bookByAlias.get(m[1].replace(/\s+/g, ""));
  if (!book) return null;
  const chapter = Number(m[2]);
  const verseStart = Number(m[3]);
  const verseEnd = m[4] ? Number(m[4]) : verseStart;
  if (chapter < 1 || chapter > book.chapters) return null;
  if (verseStart < 1 || verseEnd < verseStart || verseEnd - verseStart > 4) {
    return null;
  }
  return { book, chapter, verseStart, verseEnd };
}

type FetchChapter = (
  abbrev: string,
  chapter: number,
) => Promise<{ verses: { number: number; text: string }[] }>;

/**
 * Confere cada sugestão da IA na Bíblia do app e troca o texto pelo real.
 * O campo `text` da IA é ignorado por completo.
 */
export async function verifySmartVerses(
  raw: unknown,
  fetchChapter: FetchChapter,
): Promise<SmartVerse[]> {
  const arr = Array.isArray(raw) ? raw : [];
  const out: SmartVerse[] = [];
  const seen = new Set<string>();
  for (const item of arr as { ref?: unknown; explanation?: unknown }[]) {
    if (out.length >= 6) break;
    const parsed = parseSmartRef(typeof item?.ref === "string" ? item.ref : "");
    if (!parsed) continue;
    let chapterVerses: { number: number; text: string }[];
    try {
      chapterVerses = (await fetchChapter(parsed.book.apiAbbrev, parsed.chapter))
        .verses;
    } catch {
      continue;
    }
    const picked = chapterVerses.filter(
      (v) => v.number >= parsed.verseStart && v.number <= parsed.verseEnd,
    );
    if (picked.length !== parsed.verseEnd - parsed.verseStart + 1) continue;
    const text = picked.map((v) => v.text.trim()).filter(Boolean).join(" ");
    if (!text) continue;
    const ref =
      parsed.verseEnd > parsed.verseStart
        ? `${parsed.book.name} ${parsed.chapter}:${parsed.verseStart}-${parsed.verseEnd}`
        : `${parsed.book.name} ${parsed.chapter}:${parsed.verseStart}`;
    if (seen.has(ref)) continue;
    seen.add(ref);
    out.push({
      ref,
      text,
      explanation:
        typeof item?.explanation === "string"
          ? item.explanation.trim().slice(0, 400)
          : "",
      bookAbbrev: parsed.book.apiAbbrev,
      chapter: parsed.chapter,
      verse: parsed.verseStart,
    });
  }
  return out;
}
