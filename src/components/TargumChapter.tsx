import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  TARGUM_ATTRIBUTION,
  TARGUM_NOTICE,
  loadTargumChapter,
  targumOriginal,
  targumTransliteration,
  type TargumChapterData,
  type TargumVerse,
} from "@/lib/targum";

export interface TargumShareVerse {
  verse: number;
  original: string;
  transliteration: string;
  translation: string;
}

interface TargumChapterProps {
  /** apiAbbrev do livro no app (ex.: "sl", "jo"). */
  bookAbbrev: string;
  bookName: string;
  chapter: number;
  /** Versículos que a tradução aberta mostra (para o aviso de variante). */
  appVerseNumbers: number[];
  onShareVerse: (verse: TargumShareVerse) => void;
}

const BATCH_SIZE = 15;

type LoadState =
  | { kind: "loading-book" }
  | { kind: "error"; message: string }
  | { kind: "ready"; book: TargumChapterData; verses: TargumVerse[] };

/**
 * Capítulo inteiro no Modo Targum: cartões por versículo com as três
 * camadas — original (hebraico RTL / grego), transliteração e tradução
 * fiel nossa, gerada pela edge `targum-chapter` em lotes de 15 versículos
 * (cartões aparecem conforme cada lote chega) e cacheada para sempre.
 */
const TargumChapter = ({
  bookAbbrev,
  bookName,
  chapter,
  appVerseNumbers,
  onShareVerse,
}: TargumChapterProps) => {
  const [state, setState] = useState<LoadState>({ kind: "loading-book" });
  const [translations, setTranslations] = useState<Map<number, string>>(new Map());
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const runRef = useRef(0);

  // Baixa só o capítulo aberto (JSON estático, cache do PWA depois).
  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading-book" });
    setTranslations(new Map());
    setTranslateError(null);
    loadTargumChapter(bookAbbrev, chapter)
      .then((book) => {
        if (cancelled) return;
        setState({ kind: "ready", book, verses: book.verses });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message:
            err instanceof Error
              ? err.message
              : "Não foi possível baixar o texto original.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [bookAbbrev, chapter]);

  const verses = state.kind === "ready" ? state.verses : null;

  // Tradução em lotes: pede os versículos que ainda faltam, 15 por vez.
  const translateMissing = useCallback(async () => {
    if (!verses) return;
    const run = ++runRef.current;
    setTranslating(true);
    setTranslateError(null);
    try {
      const missing = verses
        .map((v) => v.v)
        .filter((n) => !translations.has(n));
      for (let i = 0; i < missing.length; i += BATCH_SIZE) {
        if (runRef.current !== run) return;
        const batch = missing.slice(i, i + BATCH_SIZE);
        const { data, error } = await supabase.functions.invoke("targum-chapter", {
          body: { book: bookAbbrev, chapter, verses: batch },
        });
        if (runRef.current !== run) return;
        if (error) throw error;
        const rows = (data as { verses?: { v: number; translation: string }[] })
          ?.verses;
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new Error("A tradução não veio. Tente de novo.");
        }
        setTranslations((prev) => {
          const next = new Map(prev);
          for (const row of rows) {
            if (typeof row?.v === "number" && row.translation) {
              next.set(row.v, row.translation);
            }
          }
          return next;
        });
      }
    } catch (err) {
      if (runRef.current !== run) return;
      setTranslateError(
        "Não foi possível traduzir agora. O original e a transliteração já estão aqui — tente de novo para a tradução.",
      );
      console.error("[targum] tradução:", err);
    } finally {
      if (runRef.current === run) setTranslating(false);
    }
    // translations entra só como leitura inicial dos faltantes; o lote
    // seguinte é disparado pelo retry/efeito, não por cada chegada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verses, bookAbbrev, chapter, retryKey]);

  useEffect(() => {
    if (verses) void translateMissing();
    return () => {
      runRef.current++;
    };
  }, [verses, translateMissing]);

  // Ordem de exibição: título do salmo (v.0), depois a união dos
  // versículos do original com os da tradução aberta — versículo que só
  // existe na variante TR vira aviso, nunca cartão vazio.
  const displayNumbers = useMemo(() => {
    if (!verses) return [];
    const nums = new Set<number>(verses.map((v) => v.v));
    for (const n of appVerseNumbers) nums.add(n);
    return [...nums].sort((a, b) => a - b);
  }, [verses, appVerseNumbers]);

  if (state.kind === "loading-book") {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm text-dark-muted">Abrindo o texto original…</p>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="text-center py-16">
        <p className="text-sm text-destructive mb-4">{state.message}</p>
        <button
          onClick={() => setRetryKey((k) => k + 1)}
          className="text-primary text-sm font-semibold"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const { book } = state;
  const byNumber = new Map<number, TargumVerse>(state.verses.map((v) => [v.v, v]));
  const isRtl = book.dir === "rtl";
  const doneCount = state.verses.filter((v) => translations.has(v.v)).length;

  return (
    <div className="space-y-3 animate-fade-in">
      <div className="rounded-xl border border-amber-600/40 bg-amber-500/10 px-4 py-3">
        <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          <span className="font-bold">א Modo Targum — {bookName} {chapter}</span>
          <br />
          {TARGUM_NOTICE}
        </p>
        {translating && (
          <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Traduzindo do original… {doneCount}/{state.verses.length} versículos
          </p>
        )}
        {translateError && (
          <p className="mt-2 text-xs text-destructive">
            {translateError}{" "}
            <button
              onClick={() => setRetryKey((k) => k + 1)}
              className="font-bold underline"
            >
              Tentar de novo
            </button>
          </p>
        )}
      </div>

      {displayNumbers.map((n) => {
        const verse = byNumber.get(n);
        if (!verse) {
          // Versículo só da variante Textus Receptus (ex.: Jo 5:4).
          return (
            <article
              key={n}
              id={`verse-${n}`}
              className="rounded-2xl border border-dashed border-[hsl(var(--dark-card-hover))] bg-dark-card/60 px-4 py-4"
            >
              <p className="text-xs font-bold text-dark-muted mb-1">{n}</p>
              <p className="text-sm leading-relaxed text-dark-muted">
                Este versículo consta em algumas traduções (Textus Receptus),
                mas não está no texto grego usado no Modo Targum — por isso
                não há original para mostrar aqui. Compare no modo de leitura
                normal.
              </p>
            </article>
          );
        }

        const original = targumOriginal(verse);
        const transliteration = targumTransliteration(verse);
        const translation = translations.get(n);
        const isTitle = verse.title === true || n === 0;

        return (
          <article
            key={n}
            id={n > 0 ? `verse-${n}` : undefined}
            className="rounded-2xl border border-[hsl(var(--dark-card-hover))] bg-dark-card px-4 py-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                {isTitle ? "Título do salmo" : n}
              </p>
              {!isTitle && translation && (
                <button
                  onClick={() =>
                    onShareVerse({
                      verse: n,
                      original,
                      transliteration,
                      translation,
                    })
                  }
                  title="Compartilhar no Modo Targum"
                  aria-label={`Compartilhar ${bookName} ${chapter}:${n} no Modo Targum`}
                  className="h-9 w-9 shrink-0 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 transition-all flex items-center justify-center"
                >
                  <Share2 className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                </button>
              )}
            </div>

            <p
              dir={isRtl ? "rtl" : "ltr"}
              lang={book.lang}
              className={`targum-original mt-1 text-[26px] leading-[1.9] text-dark-text ${
                isRtl ? "text-right" : "text-left"
              }`}
            >
              {original}
            </p>
            <p className="mt-1 text-[15px] italic leading-relaxed text-dark-muted">
              {transliteration}
            </p>
            {translation ? (
              <p className="font-scripture mt-2 text-[17px] leading-relaxed text-dark-text">
                {translation}
              </p>
            ) : (
              <p className="mt-2 flex items-center gap-2 text-sm text-dark-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                Traduzindo do original…
              </p>
            )}
          </article>
        );
      })}

      <p className="px-1 pt-2 text-[11px] leading-relaxed text-dark-muted">
        {TARGUM_ATTRIBUTION}
      </p>
    </div>
  );
};

export default TargumChapter;
