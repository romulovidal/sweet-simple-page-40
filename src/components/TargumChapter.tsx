import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Share2 } from "lucide-react";
import { getChapter } from "@/services/bibleApi";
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
  /** true quando a terceira camada é a KJA de apoio, não a fiel nossa. */
  fallback?: boolean;
}

interface TargumChapterProps {
  /** apiAbbrev do livro no app (ex.: "sl", "jo"). */
  bookAbbrev: string;
  bookName: string;
  chapter: number;
  /** Versículos que a tradução aberta mostra (para o aviso de variante). */
  appVerseNumbers: number[];
  onShareVerse: (verse: TargumShareVerse) => void;
  /** Seleção compartilhada com a leitura normal (ferramentas da Bíblia). */
  selectedVerses: Set<number>;
  onToggleVerse: (verseNumber: number) => void;
  /** Camadas atuais por versículo, para compartilhar os marcados. */
  onShareDataChange: (data: Map<number, TargumShareVerse>) => void;
}

const BATCH_SIZE = 6;

type LoadState =
  | { kind: "loading-book" }
  | { kind: "error"; message: string }
  | { kind: "ready"; book: TargumChapterData; verses: TargumVerse[] };

/**
 * Capítulo inteiro no Modo Targum: cartões por versículo com as três
 * camadas — original (hebraico RTL / grego), transliteração e tradução
 * fiel nossa, gerada pela edge `targum-chapter` em lotes de 6 versículos
 * (cartões aparecem conforme cada lote chega) e cacheada para sempre.
 */
const TargumChapter = ({
  bookAbbrev,
  bookName,
  chapter,
  appVerseNumbers,
  onShareVerse,
  selectedVerses,
  onToggleVerse,
  onShareDataChange,
}: TargumChapterProps) => {
  const [state, setState] = useState<LoadState>({ kind: "loading-book" });
  const [translations, setTranslations] = useState<Map<number, string>>(new Map());
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  // KJA de apoio: só exibição quando a fiel falha em todas as
  // alternativas — nunca gravada no cache como tradução nossa.
  const [fallback, setFallback] = useState<Map<number, string>>(new Map());
  const [showSources, setShowSources] = useState(false);
  // Toque na palavra: lema/transliteração/Strong/morfologia do dado.
  const [wordInfo, setWordInfo] = useState<{ verse: number; index: number } | null>(null);
  const runRef = useRef(0);

  // Baixa só o capítulo aberto (JSON estático, cache do PWA depois).
  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading-book" });
    setTranslations(new Map());
    setFallback(new Map());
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

  // Tradução em lotes: pede os versículos que ainda faltam, 6 por vez.
  // Lote que falha não derruba os outros; o que faltar no fim entra
  // como KJA de apoio (rotulada), nunca tela sem tradução.
  const translateMissing = useCallback(async () => {
    if (!verses) return;
    const run = ++runRef.current;
    setTranslating(true);
    setTranslateError(null);
    const got = new Map<number, string>(translations);
    let failed = false;
    try {
      const missing = verses.map((v) => v.v).filter((n) => !got.has(n));
      for (let i = 0; i < missing.length; i += BATCH_SIZE) {
        if (runRef.current !== run) return;
        const batch = missing.slice(i, i + BATCH_SIZE);
        try {
          const { data, error } = await supabase.functions.invoke("targum-chapter", {
            body: { book: bookAbbrev, chapter, verses: batch },
          });
          if (runRef.current !== run) return;
          if (error) throw error;
          const rows = (data as { verses?: { v: number; translation: string }[] })?.verses;
          if (!Array.isArray(rows) || rows.length === 0) throw new Error("sem tradução");
          for (const row of rows) {
            if (typeof row?.v === "number" && row.translation) got.set(row.v, row.translation);
          }
          setTranslations(new Map(got));
        } catch (err) {
          failed = true;
          console.error("[targum] lote de tradução:", err);
        }
      }
      const stillMissing = verses.map((v) => v.v).filter((n) => !got.has(n) && n > 0);
      if (stillMissing.length > 0) {
        failed = true;
        // Fallback KJA (versão que já existe no app), só exibição.
        try {
          const kja = await getChapter(bookAbbrev, chapter, "kja");
          if (runRef.current !== run) return;
          const fb = new Map<number, string>();
          for (const v of kja.verses) {
            if (stillMissing.includes(v.number)) fb.set(v.number, v.text);
          }
          setFallback(fb);
        } catch (err) {
          console.error("[targum] fallback KJA:", err);
        }
      }
      if (failed) {
        setTranslateError(
          "A tradução fiel não veio agora para alguns versículos — mostramos a KJA como apoio, marcada em cada cartão.",
        );
      }
    } finally {
      if (runRef.current === run) setTranslating(false);
    }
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

  // Camadas atuais para o compartilhar dos marcados (BiblePage).
  useEffect(() => {
    if (!verses) return;
    const data = new Map<number, TargumShareVerse>();
    for (const verse of verses) {
      if (verse.v === 0) continue;
      const translation = translations.get(verse.v) ?? fallback.get(verse.v);
      if (!translation) continue;
      data.set(verse.v, {
        verse: verse.v,
        original: targumOriginal(verse),
        transliteration: targumTransliteration(verse),
        translation,
        fallback: !translations.has(verse.v),
      });
    }
    onShareDataChange(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verses, translations, fallback]);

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
          {TARGUM_NOTICE}{" "}
          <button
            onClick={() => setShowSources((v) => !v)}
            className="font-semibold underline underline-offset-2"
          >
            fontes
          </button>
          {showSources && (
            <span className="mt-1 block text-[11px] opacity-80">{TARGUM_ATTRIBUTION}</span>
          )}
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
        const translation = translations.get(n) ?? fallback.get(n);
        const isFallback = !translations.has(n) && fallback.has(n);
        const isSelected = selectedVerses.has(n);
        const isTitle = verse.title === true || n === 0;

        return (
          <article
            key={n}
            id={n > 0 ? `verse-${n}` : undefined}
            onClick={() => { if (!isTitle) onToggleVerse(n); }}
            className={`rounded-2xl border-2 px-4 py-4 shadow-sm cursor-pointer transition-all ${
              isSelected
                ? "border-amber-400 bg-amber-500/20 ring-4 ring-amber-400/60 shadow-[0_0_24px_rgba(245,158,11,0.35)]"
                : "border-[hsl(var(--dark-card-hover))] bg-dark-card"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                {isTitle ? "Título do salmo" : n}
                {isSelected && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black normal-case tracking-normal">
                    <Check className="w-3 h-3" /> marcado
                  </span>
                )}
              </p>
              {!isTitle && translation && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onShareVerse({
                      verse: n,
                      original,
                      transliteration,
                      translation,
                      fallback: isFallback,
                    });
                  }}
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
              {verse.w.map((w, wi) => (
                <span key={wi}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      // Tocar na palavra também marca o versículo: é a maior
                      // área do cartão e antes o toque não destacava nada.
                      if (!isSelected) onToggleVerse(n);
                      setWordInfo((cur) =>
                        cur?.verse === n && cur?.index === wi ? null : { verse: n, index: wi },
                      );
                    }}
                    className={`rounded px-0.5 transition-colors ${
                      wordInfo?.verse === n && wordInfo?.index === wi
                        ? "bg-amber-500/30"
                        : "hover:bg-amber-500/15"
                    }`}
                    title="Ver lema e morfologia"
                  >
                    {w[0]}
                  </button>
                  {w[0].endsWith("־") ? "" : " "}
                </span>
              ))}
            </p>
            {wordInfo?.verse === n && verse.w[wordInfo.index] && (
              <p className="mt-1 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-dark-text">
                <span className="font-bold">{verse.w[wordInfo.index][0]}</span>
                {" — "}
                <em>{verse.w[wordInfo.index][1]}</em>
                {verse.w[wordInfo.index][2] && <> · lema <span dir={isRtl ? "rtl" : "ltr"}>{verse.w[wordInfo.index][2]}</span></>}
                {verse.w[wordInfo.index][3] && <> · {verse.w[wordInfo.index][3]}</>}
                {verse.w[wordInfo.index][4] && <> · {verse.w[wordInfo.index][4]}</>}
                {verse.w[wordInfo.index][5] === "arc" && <> · aramaico</>}
              </p>
            )}
            <p className="mt-1 text-[15px] italic leading-relaxed text-dark-muted">
              {transliteration}
            </p>
            {translation ? (
              <>
                {isFallback && (
                  <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    KJA — tradução de apoio
                  </p>
                )}
                <p className="font-scripture mt-2 text-[17px] leading-relaxed text-dark-text">
                  {translation}
                </p>
              </>
            ) : (
              <p className="mt-2 flex items-center gap-2 text-sm text-dark-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                Traduzindo do original…
              </p>
            )}
          </article>
        );
      })}


    </div>
  );
};

export default TargumChapter;
