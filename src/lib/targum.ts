/**
 * Modo Targum — dados do texto original (palavra a palavra).
 *
 * Um JSON estático por capítulo em /targum/<livro>/<capítulo>.json
 * (public/targum; o capítulo aberto baixa só o seu arquivo, ~10–70 KB),
 * gerado dos dados abertos STEPBible (TAHOT/TAGNT, CC BY 4.0). Original e
 * transliteração vêm do dado conferido, nunca da IA; a tradução fiel em
 * português é gerada pela edge function `targum-chapter`, ancorada nestas
 * palavras, e fica em cache permanente no Supabase.
 *
 * Palavra = [original, transliteração, lema, Strong, morfologia, "arc"?]
 * ("arc" só quando a palavra é aramaico num livro hebraico).
 * Título de salmo = versículo 0 com title: true.
 */

export type TargumWord = [string, string, string, string, string, string?];

export interface TargumVerse {
  v: number;
  title?: boolean;
  w: TargumWord[];
}

export interface TargumChapterData {
  schema: number;
  book: string;
  name: string;
  testament: "AT" | "NT";
  lang: string;
  dir: "rtl" | "ltr";
  attribution: string;
  c: number;
  verses: TargumVerse[];
}

export const TARGUM_ATTRIBUTION =
  "Texto original e análise: Tyndale House, Cambridge e STEPBible.org (CC BY 4.0) — https://STEPBible.github.io/STEPBible-Data";

export const TARGUM_NOTICE =
  "Tradução de estudo feita a partir do texto original — para conferir, compare com as traduções do app.";

/** apiAbbrev do app -> código do dado Targum (ordem canônica 1–66). */
export const TARGUM_BOOKS: Record<
  string,
  { code: string; testament: "AT" | "NT" }
> = {
  "gn": { code: "Gen", testament: "AT" },
  "ex": { code: "Exo", testament: "AT" },
  "lv": { code: "Lev", testament: "AT" },
  "nm": { code: "Num", testament: "AT" },
  "dt": { code: "Deu", testament: "AT" },
  "js": { code: "Jos", testament: "AT" },
  "jz": { code: "Jdg", testament: "AT" },
  "rt": { code: "Rut", testament: "AT" },
  "1sm": { code: "1Sa", testament: "AT" },
  "2sm": { code: "2Sa", testament: "AT" },
  "1rs": { code: "1Ki", testament: "AT" },
  "2rs": { code: "2Ki", testament: "AT" },
  "1cr": { code: "1Ch", testament: "AT" },
  "2cr": { code: "2Ch", testament: "AT" },
  "ed": { code: "Ezr", testament: "AT" },
  "ne": { code: "Neh", testament: "AT" },
  "et": { code: "Est", testament: "AT" },
  "job": { code: "Job", testament: "AT" },
  "sl": { code: "Psa", testament: "AT" },
  "pv": { code: "Pro", testament: "AT" },
  "ec": { code: "Ecc", testament: "AT" },
  "ct": { code: "Sng", testament: "AT" },
  "is": { code: "Isa", testament: "AT" },
  "jr": { code: "Jer", testament: "AT" },
  "lm": { code: "Lam", testament: "AT" },
  "ez": { code: "Ezk", testament: "AT" },
  "dn": { code: "Dan", testament: "AT" },
  "os": { code: "Hos", testament: "AT" },
  "jl": { code: "Jol", testament: "AT" },
  "am": { code: "Amo", testament: "AT" },
  "ob": { code: "Oba", testament: "AT" },
  "jn": { code: "Jon", testament: "AT" },
  "mq": { code: "Mic", testament: "AT" },
  "na": { code: "Nam", testament: "AT" },
  "hc": { code: "Hab", testament: "AT" },
  "sf": { code: "Zep", testament: "AT" },
  "ag": { code: "Hag", testament: "AT" },
  "zc": { code: "Zec", testament: "AT" },
  "ml": { code: "Mal", testament: "AT" },
  "mt": { code: "Mat", testament: "NT" },
  "mc": { code: "Mrk", testament: "NT" },
  "lc": { code: "Luk", testament: "NT" },
  "jo": { code: "Jhn", testament: "NT" },
  "at": { code: "Act", testament: "NT" },
  "rm": { code: "Rom", testament: "NT" },
  "1co": { code: "1Co", testament: "NT" },
  "2co": { code: "2Co", testament: "NT" },
  "gl": { code: "Gal", testament: "NT" },
  "ef": { code: "Eph", testament: "NT" },
  "fp": { code: "Php", testament: "NT" },
  "cl": { code: "Col", testament: "NT" },
  "1ts": { code: "1Th", testament: "NT" },
  "2ts": { code: "2Th", testament: "NT" },
  "1tm": { code: "1Ti", testament: "NT" },
  "2tm": { code: "2Ti", testament: "NT" },
  "tt": { code: "Tit", testament: "NT" },
  "fm": { code: "Phm", testament: "NT" },
  "hb": { code: "Heb", testament: "NT" },
  "tg": { code: "Jas", testament: "NT" },
  "1pe": { code: "1Pe", testament: "NT" },
  "2pe": { code: "2Pe", testament: "NT" },
  "1jo": { code: "1Jn", testament: "NT" },
  "2jo": { code: "2Jn", testament: "NT" },
  "3jo": { code: "3Jn", testament: "NT" },
  "jd": { code: "Jud", testament: "NT" },
  "ap": { code: "Rev", testament: "NT" },
};

const chapterCache = new Map<string, Promise<TargumChapterData>>();

export function loadTargumChapter(
  apiAbbrev: string,
  chapter: number,
): Promise<TargumChapterData> {
  const meta = TARGUM_BOOKS[apiAbbrev];
  if (!meta) return Promise.reject(new Error(`Livro sem dado Targum: ${apiAbbrev}`));
  const key = `${apiAbbrev}:${chapter}`;
  let pending = chapterCache.get(key);
  if (!pending) {
    pending = fetch(`/targum/${meta.code.toLowerCase()}/${chapter}.json`).then(
      async (res) => {
        if (!res.ok) {
          throw new Error(`Falha ao baixar o texto original (${res.status})`);
        }
        return (await res.json()) as TargumChapterData;
      },
    );
    // Falha de rede não fica em cache: próxima tentativa baixa de novo.
    pending.catch(() => chapterCache.delete(key));
    chapterCache.set(key, pending);
  }
  return pending;
}

/**
 * Junta as palavras para exibição. No hebraico, palavra terminada em maqaf
 * (־) cola na seguinte sem espaço; na transliteração, o hífen final faz o
 * mesmo papel.
 */
export function joinTargumWords(words: TargumWord[], field: 0 | 1): string {
  let out = "";
  for (const word of words) {
    const piece = word[field] ?? "";
    if (!piece) continue;
    if (out && !out.endsWith("־") && !out.endsWith("-")) out += " ";
    out += piece;
  }
  return out.trim();
}

export const targumOriginal = (verse: TargumVerse) => joinTargumWords(verse.w, 0);
export const targumTransliteration = (verse: TargumVerse) =>
  joinTargumWords(verse.w, 1);
