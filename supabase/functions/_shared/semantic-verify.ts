// Busca inteligente conferida na Bíblia real (auditoria 26/12/2026, item 4).
//
// A IA sugere SÓ referência + explicação. O texto exibido NUNCA vem da IA:
// cada referência é conferida no JSON público da Bíblia servido no deploy
// (/biblias/NVI.json, a mesma fonte da leitura) e o texto é substituído
// pelo versículo real. Referência inválida (livro/capítulo/versículo que
// não existe) é descartada. Se a Bíblia não carregar, nada é exibido
// (fail-closed): melhor nenhum resultado que versículo inventado.

export interface SemanticVerse {
  ref: string;
  text: string;
  explanation: string;
}

interface BookInfo { name: string; abbrev: string; jsonAbbrev: string; chapters: number }

// Mesma tabela de src/data/bible.ts (+ mapa apiAbbrev->json de bibleApi.ts).
const BOOKS: BookInfo[] = [
  { name: "Gênesis", abbrev: "Gn", jsonAbbrev: "gn", chapters: 50 },
  { name: "Êxodo", abbrev: "Êx", jsonAbbrev: "êx", chapters: 40 },
  { name: "Levítico", abbrev: "Lv", jsonAbbrev: "lv", chapters: 27 },
  { name: "Números", abbrev: "Nm", jsonAbbrev: "nm", chapters: 36 },
  { name: "Deuteronômio", abbrev: "Dt", jsonAbbrev: "dt", chapters: 34 },
  { name: "Josué", abbrev: "Js", jsonAbbrev: "js", chapters: 24 },
  { name: "Juízes", abbrev: "Jz", jsonAbbrev: "jz", chapters: 21 },
  { name: "Rute", abbrev: "Rt", jsonAbbrev: "rt", chapters: 4 },
  { name: "1 Samuel", abbrev: "1Sm", jsonAbbrev: "1sm", chapters: 31 },
  { name: "2 Samuel", abbrev: "2Sm", jsonAbbrev: "2sm", chapters: 24 },
  { name: "1 Reis", abbrev: "1Rs", jsonAbbrev: "1rs", chapters: 22 },
  { name: "2 Reis", abbrev: "2Rs", jsonAbbrev: "2rs", chapters: 25 },
  { name: "1 Crônicas", abbrev: "1Cr", jsonAbbrev: "1cr", chapters: 29 },
  { name: "2 Crônicas", abbrev: "2Cr", jsonAbbrev: "2cr", chapters: 36 },
  { name: "Esdras", abbrev: "Ed", jsonAbbrev: "ed", chapters: 10 },
  { name: "Neemias", abbrev: "Ne", jsonAbbrev: "ne", chapters: 13 },
  { name: "Ester", abbrev: "Et", jsonAbbrev: "et", chapters: 10 },
  { name: "Jó", abbrev: "Jó", jsonAbbrev: "jó", chapters: 42 },
  { name: "Salmos", abbrev: "Sl", jsonAbbrev: "sl", chapters: 150 },
  { name: "Provérbios", abbrev: "Pv", jsonAbbrev: "pv", chapters: 31 },
  { name: "Eclesiastes", abbrev: "Ec", jsonAbbrev: "ec", chapters: 12 },
  { name: "Cantares", abbrev: "Ct", jsonAbbrev: "ct", chapters: 8 },
  { name: "Isaías", abbrev: "Is", jsonAbbrev: "is", chapters: 66 },
  { name: "Jeremias", abbrev: "Jr", jsonAbbrev: "jr", chapters: 52 },
  { name: "Lamentações", abbrev: "Lm", jsonAbbrev: "lm", chapters: 5 },
  { name: "Ezequiel", abbrev: "Ez", jsonAbbrev: "ez", chapters: 48 },
  { name: "Daniel", abbrev: "Dn", jsonAbbrev: "dn", chapters: 12 },
  { name: "Oséias", abbrev: "Os", jsonAbbrev: "os", chapters: 14 },
  { name: "Joel", abbrev: "Jl", jsonAbbrev: "jl", chapters: 3 },
  { name: "Amós", abbrev: "Am", jsonAbbrev: "am", chapters: 9 },
  { name: "Obadias", abbrev: "Ob", jsonAbbrev: "ob", chapters: 1 },
  { name: "Jonas", abbrev: "Jn", jsonAbbrev: "jn", chapters: 4 },
  { name: "Miquéias", abbrev: "Mq", jsonAbbrev: "mq", chapters: 7 },
  { name: "Naum", abbrev: "Na", jsonAbbrev: "na", chapters: 3 },
  { name: "Habacuque", abbrev: "Hc", jsonAbbrev: "hc", chapters: 3 },
  { name: "Sofonias", abbrev: "Sf", jsonAbbrev: "sf", chapters: 3 },
  { name: "Ageu", abbrev: "Ag", jsonAbbrev: "ag", chapters: 2 },
  { name: "Zacarias", abbrev: "Zc", jsonAbbrev: "zc", chapters: 14 },
  { name: "Malaquias", abbrev: "Ml", jsonAbbrev: "ml", chapters: 4 },
  { name: "Mateus", abbrev: "Mt", jsonAbbrev: "mt", chapters: 28 },
  { name: "Marcos", abbrev: "Mc", jsonAbbrev: "mc", chapters: 16 },
  { name: "Lucas", abbrev: "Lc", jsonAbbrev: "lc", chapters: 24 },
  { name: "João", abbrev: "Jo", jsonAbbrev: "jo", chapters: 21 },
  { name: "Atos", abbrev: "At", jsonAbbrev: "at", chapters: 28 },
  { name: "Romanos", abbrev: "Rm", jsonAbbrev: "rm", chapters: 16 },
  { name: "1 Coríntios", abbrev: "1Co", jsonAbbrev: "1co", chapters: 16 },
  { name: "2 Coríntios", abbrev: "2Co", jsonAbbrev: "2co", chapters: 13 },
  { name: "Gálatas", abbrev: "Gl", jsonAbbrev: "gl", chapters: 6 },
  { name: "Efésios", abbrev: "Ef", jsonAbbrev: "ef", chapters: 6 },
  { name: "Filipenses", abbrev: "Fp", jsonAbbrev: "fp", chapters: 4 },
  { name: "Colossenses", abbrev: "Cl", jsonAbbrev: "cl", chapters: 4 },
  { name: "1 Tessalonicenses", abbrev: "1Ts", jsonAbbrev: "1ts", chapters: 5 },
  { name: "2 Tessalonicenses", abbrev: "2Ts", jsonAbbrev: "2ts", chapters: 3 },
  { name: "1 Timóteo", abbrev: "1Tm", jsonAbbrev: "1tn", chapters: 6 },
  { name: "2 Timóteo", abbrev: "2Tm", jsonAbbrev: "2tm", chapters: 4 },
  { name: "Tito", abbrev: "Tt", jsonAbbrev: "tt", chapters: 3 },
  { name: "Filemom", abbrev: "Fm", jsonAbbrev: "fm", chapters: 1 },
  { name: "Hebreus", abbrev: "Hb", jsonAbbrev: "hb", chapters: 13 },
  { name: "Tiago", abbrev: "Tg", jsonAbbrev: "tg", chapters: 5 },
  { name: "1 Pedro", abbrev: "1Pe", jsonAbbrev: "1pe", chapters: 5 },
  { name: "2 Pedro", abbrev: "2Pe", jsonAbbrev: "2pe", chapters: 3 },
  { name: "1 João", abbrev: "1Jo", jsonAbbrev: "1jo", chapters: 5 },
  { name: "2 João", abbrev: "2Jo", jsonAbbrev: "2jo", chapters: 1 },
  { name: "3 João", abbrev: "3Jo", jsonAbbrev: "3jo", chapters: 1 },
  { name: "Judas", abbrev: "Jd", jsonAbbrev: "jd", chapters: 1 },
  { name: "Apocalipse", abbrev: "Ap", jsonAbbrev: "ap", chapters: 22 },
];

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9:]+/g, " ").trim();

const BOOK_BY_ALIAS = new Map<string, BookInfo>();
for (const book of BOOKS) {
  BOOK_BY_ALIAS.set(normalize(book.name), book);
  BOOK_BY_ALIAS.set(normalize(book.abbrev), book);
  BOOK_BY_ALIAS.set(normalize(book.jsonAbbrev), book);
}
// Aliases comuns que a IA usa.
for (const [alias, jsonAbbrev] of Object.entries({
  "salmo": "sl", "cantico dos canticos": "ct", "cantares de salomao": "ct",
  "atos dos apostolos": "at", "eclesiastes": "ec", "apocalipse de joao": "ap",
})) {
  const book = BOOKS.find((b) => b.jsonAbbrev === jsonAbbrev);
  if (book) BOOK_BY_ALIAS.set(alias, book);
}

export interface ParsedRef {
  book: BookInfo;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

/** "Filipenses 4:6-7", "Sl 23:1", "1 Coríntios 13:4" -> referência ou null. */
export function parseSemanticRef(ref: string): ParsedRef | null {
  if (typeof ref !== "string") return null;
  const m = normalize(ref).replace(/^([123])([a-z])/, "$1 $2").match(
    /^((?:[123] )?[a-z ]+?) (\d{1,3}):(\d{1,3})(?: (\d{1,3}))?$/,
  );
  if (!m) return null;
  const book = BOOK_BY_ALIAS.get(m[1].trim()) ??
    BOOK_BY_ALIAS.get(m[1].replace(/\s+/g, ""));
  if (!book) return null;
  const chapter = Number(m[2]);
  const verseStart = Number(m[3]);
  const verseEnd = m[4] ? Number(m[4]) : verseStart;
  if (chapter < 1 || chapter > book.chapters) return null;
  if (verseStart < 1 || verseEnd < verseStart || verseEnd - verseStart > 4) return null;
  return { book, chapter, verseStart, verseEnd };
}

type BibleData = { abbrev: string; chapters: string[][] }[];

let bibleCache: Promise<BibleData | null> | null = null;

function loadBible(appOrigin: string): Promise<BibleData | null> {
  if (!bibleCache) {
    bibleCache = fetch(`${appOrigin}/biblias/NVI.json`)
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json() as BibleData;
        return Array.isArray(data) && data.length > 0 ? data : null;
      })
      .catch(() => null);
    // Falha não fica grudada no isolate: próxima chamada tenta de novo.
    bibleCache.then((data) => { if (!data) bibleCache = null; });
  }
  return bibleCache;
}

/**
 * Confere cada sugestão na Bíblia real. `bibleOverride` é só para teste.
 * Devolve no máximo 6 versículos, texto sempre da Bíblia, referência
 * reescrita no formato canônico do app.
 */
export async function verifySemanticVerses(
  raw: unknown,
  appOrigin: string,
  bibleOverride?: BibleData | null,
): Promise<SemanticVerse[]> {
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { verses?: unknown[] })?.verses)
    ? (raw as { verses: unknown[] }).verses
    : Array.isArray((raw as { results?: unknown[] })?.results)
    ? (raw as { results: unknown[] }).results
    : [];
  if (arr.length === 0) return [];
  const bible = bibleOverride !== undefined ? bibleOverride : await loadBible(appOrigin);
  if (!bible) return [];
  const byAbbrev = new Map(bible.map((b) => [b.abbrev.toLowerCase(), b]));
  const out: SemanticVerse[] = [];
  const seen = new Set<string>();
  for (const item of arr as { ref?: unknown; explanation?: unknown }[]) {
    if (out.length >= 6) break;
    const parsed = parseSemanticRef(typeof item?.ref === "string" ? item.ref : "");
    if (!parsed) continue;
    const bookData = byAbbrev.get(parsed.book.jsonAbbrev);
    const chapterVerses = bookData?.chapters[parsed.chapter - 1];
    if (!chapterVerses) continue;
    if (parsed.verseEnd > chapterVerses.length) continue;
    const text = chapterVerses
      .slice(parsed.verseStart - 1, parsed.verseEnd)
      .map((t) => t.trim())
      .filter(Boolean)
      .join(" ");
    if (!text) continue;
    const ref = parsed.verseEnd > parsed.verseStart
      ? `${parsed.book.name} ${parsed.chapter}:${parsed.verseStart}-${parsed.verseEnd}`
      : `${parsed.book.name} ${parsed.chapter}:${parsed.verseStart}`;
    if (seen.has(ref)) continue;
    seen.add(ref);
    out.push({
      ref,
      text,
      explanation: typeof item?.explanation === "string"
        ? item.explanation.trim().slice(0, 400)
        : "",
    });
  }
  return out;
}
