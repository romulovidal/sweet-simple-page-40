import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Share2 } from "lucide-react";
import { getChapter } from "@/services/bibleApi";
import { supabase } from "@/integrations/supabase/client";
import {
  TARGUM_BOOK_LIST,
  chapterTenses,
  loadLexEntry,
  verseGrammar,
  wordLesson,
  type LexEntry,
} from "@/lib/targumStudy";
import VersePreviewModal, {
  type VersePreviewTarget,
} from "@/components/VersePreviewModal";
import {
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
  /** Cor de destaque salva por versículo (Destacar da barra). */
  highlightColors?: Map<number, string>;
  onToggleVerse: (verseNumber: number) => void;
  /** Camadas atuais por versículo + total esperado do capítulo. */
  onShareDataChange: (data: Map<number, TargumShareVerse>, expected: number) => void;
  /** Concordância: abre outro versículo já no Modo Targum. */
  onOpenVerse?: (bookAbbrev: string, chapter: number, verse: number) => void;
}

const BATCH_SIZE = 6;

// Marcar a palavra em qualquer camada (pedido do Rômulo, 26/12): a
// transliteração mapeia 1:1 com o original; o português é alinhado
// pelos significados curtos em português de cada lema (cache na edge).
// Sem correspondência confiável, nada é inventado: o app mostra as
// palavras do versículo para a pessoa escolher.
const PT_STOP = new Set(
  ("a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para com sem que e ou mas se ao aos à às " +
    "meu minha meus minhas teu tua seu sua seus suas nosso nossa ele ela eles elas eu tu nós vós me te lhe lhes vos " +
    "é são foi foram ser está estão estava como quando onde quem qual isso isto aquilo esse essa este esta esses essas " +
    "já não sim muito mais menos também só apenas ainda assim então porque pois portanto sobre entre até desde contra perante " +
    "lhe o a lo la los las mo ma").split(" "),
);
const normPt = (w: string) =>
  w.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
const ptStem = (w: string) => {
  const n = normPt(w);
  const stem = n.replace(
    /(mente|ando|endo|indo|ados|adas|ado|ada|aram|eram|iram|aria|eria|iria|asse|esse|isse|arei|erei|irei|ara|era|ira|ava|eva|iva|ou|eu|iu|am|em|ar|er|ir|a|e|o|s)$/,
    "",
  );
  return stem.length >= 3 ? stem : n;
};
const baseStrong = (strong: string) => strong.replace(/^([HG]\d+)[A-Z]$/, "$1");

/** Alinha tokens do português (índice na frase) à palavra do original. */
function alignPortuguese(
  translation: string,
  words: TargumVerse["w"],
  meanings: Record<string, string>,
): Map<number, number> {
  const tokens = translation.split(/\s+/).filter(Boolean);
  const scored: { token: number; word: number; score: number }[] = [];
  tokens.forEach((raw, ti) => {
    const clean = normPt(raw);
    if (!clean || PT_STOP.has(clean)) return;
    const stem = ptStem(raw);
    words.forEach((w, wi) => {
      let score = 0;
      const meaning = meanings[w[3]] ?? meanings[baseStrong(w[3])] ?? "";
      for (const mw of meaning.split(/[^\p{L}]+/u).filter(Boolean)) {
        const mStem = ptStem(mw);
        if (!mStem) continue;
        if (mStem === stem) score = Math.max(score, 10);
        else if (
          Math.min(mStem.length, stem.length) >= 4 &&
          (mStem.startsWith(stem) || stem.startsWith(mStem))
        )
          score = Math.max(score, 8);
        else {
          let common = 0;
          while (common < Math.min(mStem.length, stem.length) && mStem[common] === stem[common]) common++;
          if (common >= 5) score = Math.max(score, 6);
        }
      }
      // Sinônimo consagrado da tradução (Verbo = logos/palavra).
      const synonyms: Record<string, string[]> = {
        verbo: ["palavra"], cristo: ["ungido", "messias"], messias: ["ungido", "cristo"],
      };
      for (const syn of synonyms[clean] ?? []) {
        if (meaning.split(/[^\p{L}]+/u).some((mw) => ptStem(mw) === ptStem(syn)))
          score = Math.max(score, 9);
      }
      // Nome próprio: português parecido com a transliteração (Davi~david).
      const translit = normPt(w[1]);
      if (clean.length >= 4 && translit.length >= 4 &&
          (translit.startsWith(clean) || clean.startsWith(translit)))
        score = Math.max(score, 7);
      if (score > 0) scored.push({ token: ti, word: wi, score });
    });
  });
  scored.sort((a, b) => b.score - a.score);
  const out = new Map<number, number>();
  const usedWords = new Set<number>();
  for (const c of scored) {
    if (out.has(c.token) || usedWords.has(c.word)) continue;
    out.set(c.token, c.word);
    usedWords.add(c.word);
  }
  return out;
}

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
  highlightColors,
  onToggleVerse,
  onShareDataChange,
  onOpenVerse,
}: TargumChapterProps) => {
  const [state, setState] = useState<LoadState>({ kind: "loading-book" });
  const [translations, setTranslations] = useState<Map<number, string>>(new Map());
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [loadRetryKey, setLoadRetryKey] = useState(0);
  const [translateRetryKey, setTranslateRetryKey] = useState(0);
  const [meaningsRetryKey, setMeaningsRetryKey] = useState(0);
  const [meaningsError, setMeaningsError] = useState(false);
  // KJA de apoio: só exibição quando a fiel falha em todas as
  // alternativas — nunca gravada no cache como tradução nossa.
  const [fallback, setFallback] = useState<Map<number, string>>(new Map());
  // Toque na palavra: lema/transliteração/Strong/morfologia do dado.
  const [wordInfo, setWordInfo] = useState<{ verse: number; index: number } | null>(null);
  // Palavra tocada na camada do português e, quando não há
  // correspondência confiável, o aviso honesto com as palavras do verso.
  const [ptSel, setPtSel] = useState<{ verse: number; token: number; text: string } | null>(null);
  const [ptUnmapped, setPtUnmapped] = useState<{ verse: number; text: string; loading?: boolean } | null>(null);
  const meaningsRef = useRef<Record<string, string>>({});
  const verseMeaningsRef = useRef<Set<string>>(new Set());
  // Camadas de entendimento: léxico da palavra tocada, gramática do
  // versículo, nuance (IA só ao tocar, com cache) e tempos do capítulo.
  const [lex, setLex] = useState<{ strong: string; entry: LexEntry | null } | null>(null);
  // Significado curto em português de cada lema da família/raiz
  // (edge com cache permanente por lema).
  const [meanings, setMeanings] = useState<Record<string, string>>({});
  const [meaningsLoading, setMeaningsLoading] = useState(false);
  const [grammarVerse, setGrammarVerse] = useState<number | null>(null);
  const [showTenses, setShowTenses] = useState(false);
  // Modal da concordância: referência abre o versículo conectado aqui.
  const [preview, setPreview] = useState<VersePreviewTarget | null>(null);
  const [nuance, setNuance] = useState<Map<number, { loading?: boolean; title?: string; text?: string; error?: string }>>(new Map());
  const runRef = useRef(0);

  // Baixa só o capítulo aberto (JSON estático, cache do PWA depois).
  useEffect(() => {
    let cancelled = false;
    // Nada do capítulo anterior vaza para o próximo: palavra tocada,
    // gramática, nuance, tempos, modal e seleção de português resetam.
    setState({ kind: "loading-book" });
    setTranslations(new Map());
    setFallback(new Map());
    setTranslateError(null);
    setTranslating(false);
    setWordInfo(null);
    setPtSel(null);
    setPtUnmapped(null);
    setLex(null);
    setGrammarVerse(null);
    setShowTenses(false);
    setPreview(null);
    setNuance(new Map());
    setMeaningsError(false);
    onShareDataChange(new Map(), 0);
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
    // onShareDataChange fora das dependências: reset só na troca/retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookAbbrev, chapter, loadRetryKey]);

  const verses = state.kind === "ready" ? state.verses : null;

  // Raiz/família + concordância da palavra tocada (índice estático).
  useEffect(() => {
    if (!wordInfo || !verses) return;
    const word = verses.find((v) => v.v === wordInfo.verse)?.w[wordInfo.index];
    const strong = word?.[3];
    if (!strong) { setLex(null); return; }
    let cancelled = false;
    loadLexEntry(strong).then((entry) => {
      if (!cancelled) setLex({ strong, entry });
    });
    return () => { cancelled = true; };
  }, [wordInfo, verses]);

  // Significados em lotes de 16 (teto da edge): versículo longo tem até
  // 35 Strong únicos — pedir todos de uma vez cortava em 16 em silêncio
  // e desalinhava o português. Pagina até o lote completo.
  const fetchMeanings = useCallback(async (
    lemmas: { strong: string; lemma: string; translit: string }[],
  ): Promise<Record<string, string>> => {
    const out: Record<string, string> = {};
    for (let i = 0; i < lemmas.length; i += 16) {
      const batch = lemmas.slice(i, i + 16);
      const { data, error } = await supabase.functions.invoke("targum-chapter", {
        body: { mode: "meanings", book: bookAbbrev, chapter, lemmas: batch },
      });
      if (error) throw error;
      const got = (data as { meanings?: Record<string, string> })?.meanings;
      if (got) Object.assign(out, got);
    }
    return out;
  }, [bookAbbrev, chapter]);

  // Significados da palavra tocada + família (cache permanente na edge).
  useEffect(() => {
    const entry = lex?.entry;
    if (!entry || !lex) return;
    const wanted = [
      { strong: lex.strong, lemma: entry[0], translit: entry[1] },
      ...entry[5].map((f) => ({ strong: f[0], lemma: f[1], translit: f[2] })),
    // Strong com sufixo (H7462B, H3068G) é palavra real do índice:
    // filtrar fora era o defeito "família sem significado".
    ].filter((l) => /^[HG]\d+[A-Z]?$/.test(l.strong));
    const missing = wanted.filter((l) => !meanings[l.strong]);
    if (missing.length === 0) return;
    let cancelled = false;
    setMeaningsLoading(true);
    setMeaningsError(false);
    fetchMeanings(missing)
      .then((got) => {
        if (cancelled) return;
        if (Object.keys(got).length > 0) {
          meaningsRef.current = { ...meaningsRef.current, ...got };
          setMeanings((cur) => ({ ...cur, ...got }));
        }
        if (missing.some((l) => !got[l.strong])) setMeaningsError(true);
      })
      .catch((err) => {
        console.error("[targum] significados:", err);
        if (!cancelled) setMeaningsError(true);
      })
      .finally(() => { if (!cancelled) setMeaningsLoading(false); });
    return () => { cancelled = true; };
    // meanings fora das dependências: só busca quando muda a palavra.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lex, fetchMeanings, meaningsRetryKey]);

  useEffect(() => { meaningsRef.current = meanings; }, [meanings]);

  // Significados de todas as palavras do versículo (cache permanente na
  // edge), para alinhar o português e destacar a palavra nas 3 camadas.
  const ensureVerseMeanings = useCallback(async (verse: TargumVerse) => {
    const key = `${bookAbbrev}:${chapter}:${verse.v}`;
    if (verseMeaningsRef.current.has(key)) return meaningsRef.current;
    verseMeaningsRef.current.add(key);
    const seen = new Set<string>();
    const lemmas = verse.w
      .map((w) => ({ strong: w[3], lemma: w[2], translit: w[1] }))
      .filter((l) => /^[HG]\d+[A-Z]?$/.test(l.strong) && !seen.has(l.strong) && seen.add(l.strong))
      .filter((l) => !meaningsRef.current[l.strong]);
    if (lemmas.length === 0) return meaningsRef.current;
    try {
      const got = await fetchMeanings(lemmas);
      if (Object.keys(got).length > 0) {
        meaningsRef.current = { ...meaningsRef.current, ...got };
        setMeanings((cur) => ({ ...cur, ...got }));
      }
      // Lote incompleto não marca como pronto: próximo toque tenta de novo.
      if (lemmas.some((l) => !got[l.strong])) verseMeaningsRef.current.delete(key);
    } catch (err) {
      verseMeaningsRef.current.delete(key);
      console.error("[targum] significados do versículo:", err);
    }
    return meaningsRef.current;
  }, [bookAbbrev, chapter, fetchMeanings]);

  // Toque numa palavra do original ou da transliteração (1:1).
  const selectWord = useCallback((verse: TargumVerse, wi: number) => {
    const n = verse.v;
    const sameWord = wordInfo?.verse === n && wordInfo?.index === wi;
    if (!selectedVerses.has(n) || sameWord) onToggleVerse(n);
    setWordInfo(sameWord ? null : { verse: n, index: wi });
    setPtSel(null);
    setPtUnmapped(null);
    if (!sameWord) void ensureVerseMeanings(verse);
  }, [wordInfo, selectedVerses, onToggleVerse, ensureVerseMeanings]);

  // Toque numa palavra do português: alinha com o original pelos
  // significados; sem correspondência confiável, mostra as palavras
  // do versículo para escolher — nunca inventa a ligação.
  const selectPortugueseWord = useCallback(async (
    verse: TargumVerse, token: number, text: string, translation: string,
  ) => {
    const n = verse.v;
    if (ptSel?.verse === n && ptSel.token === token) {
      if (selectedVerses.has(n)) onToggleVerse(n);
      setWordInfo(null); setPtSel(null); setPtUnmapped(null);
      return;
    }
    setPtSel({ verse: n, token, text });
    if (!selectedVerses.has(n)) onToggleVerse(n);
    setPtUnmapped({ verse: n, text, loading: true });
    const all = await ensureVerseMeanings(verse);
    const wi = alignPortuguese(translation, verse.w, all).get(token);
    if (wi !== undefined) {
      setWordInfo({ verse: n, index: wi });
      setPtUnmapped(null);
    } else {
      setWordInfo(null);
      setPtUnmapped({ verse: n, text });
    }
  }, [ptSel, selectedVerses, onToggleVerse, ensureVerseMeanings]);

  // Nuance da tradução: IA só ao tocar, resultado em cache no servidor.
  const loadNuance = useCallback(async (verseNumber: number, translation: string) => {
    setNuance((cur) => new Map(cur).set(verseNumber, { loading: true }));
    try {
      const { data, error } = await supabase.functions.invoke("targum-chapter", {
        body: { mode: "nuance", book: bookAbbrev, chapter, verse: verseNumber, translation },
      });
      if (error) throw error;
      const d = data as { hasNuance?: boolean; title?: string; explanation?: string };
      setNuance((cur) => new Map(cur).set(verseNumber, {
        title: d.hasNuance ? (d.title || "Nuance da tradução") : "Sem nuance especial",
        text: d.hasNuance
          ? (d.explanation || "")
          : "Neste versículo a tradução fiel segue o sentido direto do original, sem outro sentido provável disputando.",
      }));
    } catch (err) {
      console.error("[targum] nuance:", err);
      setNuance((cur) => new Map(cur).set(verseNumber, {
        error: "Não foi possível verificar a nuance agora. Toque de novo para tentar.",
      }));
    }
  }, [bookAbbrev, chapter]);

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
      let uncovered = stillMissing;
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
          uncovered = stillMissing.filter((n) => !fb.has(n));
        } catch (err) {
          console.error("[targum] fallback KJA:", err);
        }
      }
      if (uncovered.length > 0) {
        // Fiel e KJA falharam: erro honesto, nunca afirmar que mostrou
        // a KJA nem deixar o cartão em "Traduzindo…" para sempre.
        setTranslateError(
          `Não foi possível traduzir agora ${uncovered.length === 1 ? "o versículo" : "os versículos"} ${uncovered.join(", ")} — nem a tradução fiel nem a KJA de apoio vieram.`,
        );
      } else if (failed) {
        setTranslateError(
          "A tradução fiel não veio agora para alguns versículos — mostramos a KJA como apoio, marcada em cada cartão.",
        );
      }
    } finally {
      if (runRef.current === run) setTranslating(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verses, bookAbbrev, chapter, translateRetryKey]);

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
    if (!verses) {
      onShareDataChange(new Map(), 0);
      return;
    }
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
    onShareDataChange(data, verses.filter((v) => v.v > 0).length);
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
          onClick={() => setLoadRetryKey((k) => k + 1)}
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
          <br />
          <span className="font-semibold">
            Toque numa palavra — no original, na transliteração ou no
            português — para ver raiz, família e significado.
          </span>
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
              onClick={() => setTranslateRetryKey((k) => k + 1)}
              className="font-bold underline"
            >
              Tentar de novo
            </button>
          </p>
        )}
      </div>

      {/* Tempos verbais do capítulo inteiro */}
      <div className="rounded-xl border border-[hsl(var(--dark-card-hover))] bg-dark-card px-4 py-3">
        <button
          onClick={(e) => { e.stopPropagation(); setShowTenses((v) => !v); }}
          className="flex w-full items-center justify-between text-left"
          aria-expanded={showTenses}
        >
          <span className="text-sm font-bold text-dark-text">⏳ Tempos verbais do capítulo</span>
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">{showTenses ? "fechar" : "abrir"}</span>
        </button>
        {showTenses && (() => {
          const t = chapterTenses(state.verses, book.lang);
          return (
            <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-dark-text">
              <p>{t.reading}</p>
              <p className="flex flex-wrap gap-1.5">
                {t.counts.map((c) => (
                  <span key={c.label} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                    {c.label} ×{c.count}
                  </span>
                ))}
              </p>
              <div className="space-y-1">
                {t.perVerse.map((pv) => (
                  <p key={pv.verse} className="text-dark-muted">
                    <span className="font-bold text-dark-text">v.{pv.verse}</span>{" "}
                    {pv.labels.join(" → ")}
                  </p>
                ))}
              </div>
            </div>
          );
        })()}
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
            aria-pressed={!isTitle ? isSelected : undefined}
            className={`rounded-2xl border-2 px-4 py-4 shadow-sm cursor-pointer transition-all ${
              isSelected
                ? "border-amber-400 bg-amber-500/20 ring-4 ring-amber-400/60"
                : "border-[hsl(var(--dark-card-hover))] bg-dark-card"
            }`}
            style={
              isSelected
                ? {
                    borderColor: "#f59e0b",
                    backgroundColor: "rgba(245,158,11,0.22)",
                    boxShadow:
                      "0 0 0 3px rgba(245,158,11,0.55), 0 0 24px rgba(245,158,11,0.35)",
                  }
                : highlightColors?.get(n)
                  ? {
                      borderColor: highlightColors.get(n),
                      boxShadow: `inset 6px 0 0 0 ${highlightColors.get(n)}`,
                    }
                  : undefined
            }
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                {isTitle ? "Título do salmo" : n}
                {isSelected && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black normal-case tracking-normal">
                    <Check className="w-3 h-3" /> marcado
                  </span>
                )}
                {!isSelected && highlightColors?.get(n) && (
                  <span
                    className="ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-black normal-case tracking-normal"
                    style={{ backgroundColor: highlightColors.get(n) }}
                  >
                    destacado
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
                      selectWord(verse, wi);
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
            <p className="mt-1 text-[15px] italic leading-relaxed text-dark-muted">
              {verse.w.map((w, wi) => (
                <span key={wi}>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); selectWord(verse, wi); }}
                    className={`rounded px-0.5 transition-colors ${
                      wordInfo?.verse === n && wordInfo?.index === wi
                        ? "bg-amber-500/40 font-bold text-dark-text"
                        : "hover:bg-amber-500/15"
                    }`}
                    title="Ver raiz, família e significado"
                  >
                    {w[1]}
                  </button>
                  {w[1].endsWith("-") ? "" : " "}
                </span>
              ))}
            </p>
            {translation ? (
              <>
                {isFallback && (
                  <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    KJA — tradução de apoio
                  </p>
                )}
                <p className="font-scripture mt-2 text-[17px] leading-relaxed text-dark-text">
                  {(() => {
                    const align = alignPortuguese(translation, verse.w, meanings);
                    let token = -1;
                    return (translation.match(/\S+|\s+/g) ?? []).map((part, pi) => {
                      if (!/\S/.test(part) || !/[\p{L}]/u.test(part)) {
                        if (/\S/.test(part)) token++;
                        return <span key={pi}>{part}</span>;
                      }
                      token++;
                      const ti = token;
                      const active =
                        (ptSel?.verse === n && ptSel.token === ti) ||
                        (wordInfo?.verse === n && align.get(ti) === wordInfo.index);
                      return (
                        <button
                          key={pi}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void selectPortugueseWord(verse, ti, part.replace(/[^\p{L}'-]/gu, ""), translation);
                          }}
                          className={`rounded px-0.5 transition-colors ${
                            active ? "bg-amber-500/40 font-bold" : "hover:bg-amber-500/15"
                          }`}
                          title="Ver a palavra no original: raiz, família e significado"
                        >
                          {part}
                        </button>
                      );
                    });
                  })()}
                </p>
              </>
            ) : translating ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-dark-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                Traduzindo do original…
              </p>
            ) : (
              <p className="mt-2 text-sm text-destructive">
                Não foi possível traduzir este versículo agora.{" "}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setTranslateRetryKey((k) => k + 1);
                  }}
                  className="font-bold underline"
                >
                  Tentar novamente
                </button>
              </p>
            )}
            {wordInfo?.verse === n && verse.w[wordInfo.index] && (() => {
              const w = verse.w[wordInfo.index];
              const lesson = wordLesson(w, book.lang);
              const entry = lex?.strong === w[3] ? lex.entry : null;
              return (
                <div
                  className="mt-1 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-dark-text"
                  onClick={(e) => e.stopPropagation()}
                >
                  {ptSel?.verse === n && (
                    <p className="mb-1">
                      Você tocou em <span className="font-bold">“{ptSel.text}”</span> no
                      português — no original é a palavra abaixo.
                    </p>
                  )}
                  <p>
                    <span className="font-bold">{w[0]}</span> — <em>{w[1]}</em>
                    {w[2] && <> · lema <span dir={isRtl ? "rtl" : "ltr"}>{w[2]}</span></>}
                    {w[5] === "arc" && <> · aramaico</>}
                  </p>
                  <p className="mt-1 font-bold text-amber-800 dark:text-amber-200">{lesson.headline}</p>
                  {lesson.meaning && <p className="mt-0.5">{lesson.meaning}</p>}
                  {lesson.details.length > 0 && (
                    <p className="mt-0.5 text-dark-muted">{lesson.details.join(" · ")}</p>
                  )}
                  {entry && (
                    <>
                      <p className="mt-2">
                        <span className="font-bold">Raiz {entry[4]}</span>
                        {" "}· aparece {entry[2]}× na Bíblia
                        {(meanings[w[3]] ?? meanings[baseStrong(w[3])]) && (
                          <> · <span className="font-semibold">{entry[0]} ({entry[1]})</span> = {meanings[w[3]] ?? meanings[baseStrong(w[3])]}</>
                        )}
                      </p>
                      {entry[5].length > 0 && (
                        <div className="mt-1">
                          <p className="font-bold">Mesma família</p>
                          <ul className="mt-0.5 space-y-0.5 text-dark-muted">
                            {entry[5].map((f) => (
                              <li key={f[0]}>
                                <span className="font-semibold text-dark-text">{f[1]}</span>{" "}
                                ({f[2]}, {f[3]}×)
                                {meanings[f[0]]
                                  ? <> — {meanings[f[0]]}</>
                                  : meaningsLoading
                                    ? <> — …</>
                                    : <> — significado indisponível agora</>}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {meaningsError && !meaningsLoading && (
                        <p className="mt-1 text-destructive">
                          Alguns significados não vieram agora.{" "}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setMeaningsRetryKey((k) => k + 1);
                            }}
                            className="font-bold underline"
                          >
                            Tentar novamente
                          </button>
                        </p>
                      )}
                      <p className="mt-1 font-bold">Onde mais aparece</p>
                      <p className="mt-0.5 flex flex-wrap gap-1.5">
                        {entry[3].slice(0, 24).map((r, ri) => {
                          const [abbrev, name] = TARGUM_BOOK_LIST[r[0]] || ["", ""];
                          const here = abbrev === bookAbbrev && r[1] === chapter && r[2] === n;
                          return (
                            <button
                              key={ri}
                              disabled={here}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreview({
                                  kind: "verse",
                                  abbrev,
                                  name,
                                  chapter: r[1],
                                  verse: r[2],
                                  strong: w[3],
                                });
                              }}
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                here
                                  ? "bg-amber-500 text-black"
                                  : "bg-amber-500/15 text-amber-800 dark:text-amber-200 active:scale-95"
                              }`}
                            >
                              {name} {r[1]}:{r[2]}
                            </button>
                          );
                        })}
                        {entry[2] > 24 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreview({
                                kind: "list",
                                title: `${entry[0]} (${entry[1]}) — onde mais aparece`,
                                total: entry[2],
                                strong: w[3],
                                refs: entry[3].map((r) => {
                                  const [abbrev, name] =
                                    TARGUM_BOOK_LIST[r[0]] || ["", ""];
                                  return {
                                    abbrev,
                                    name,
                                    chapter: r[1],
                                    verse: r[2],
                                  };
                                }),
                              });
                            }}
                            className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-black active:scale-95"
                          >
                            e mais {entry[2] - 24} ocorrências
                          </button>
                        )}
                      </p>
                    </>
                  )}
                </div>
              );
            })()}
            {ptUnmapped?.verse === n && (
              <div
                className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-dark-text"
                onClick={(e) => e.stopPropagation()}
              >
                {ptUnmapped.loading ? (
                  <p className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Procurando “{ptUnmapped.text}” no original…
                  </p>
                ) : (
                  <>
                    <p>
                      <span className="font-bold">“{ptUnmapped.text}”</span> não tem uma
                      palavra correspondente direta neste versículo — pode vir de um
                      sufixo ou da forma de traduzir. Toque numa palavra do original
                      para estudar:
                    </p>
                    <p className="mt-1.5 flex flex-wrap gap-1.5">
                      {verse.w.map((w, wi) => (
                        <button
                          key={wi}
                          onClick={(e) => { e.stopPropagation(); selectWord(verse, wi); }}
                          className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[12px] font-semibold text-amber-800 dark:text-amber-200 active:scale-95"
                        >
                          {w[0]} ({w[1]})
                          {(meanings[w[3]] ?? meanings[baseStrong(w[3])])
                            ? <> — {meanings[baseStrong(w[3])] ?? meanings[w[3]]}</>
                            : null}
                        </button>
                      ))}
                    </p>
                  </>
                )}
              </div>
            )}
            {!isTitle && (
              <div className="mt-3 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setGrammarVerse((cur) => (cur === n ? null : n))}
                  className="rounded-full bg-amber-500/15 px-3 py-1 text-[12px] font-bold text-amber-800 dark:text-amber-200 active:scale-95"
                  aria-expanded={grammarVerse === n}
                >
                  Gramática do versículo
                </button>
                {translation && !isFallback && (
                  <button
                    onClick={() => { if (!nuance.get(n)?.loading) void loadNuance(n, translation); }}
                    className="rounded-full bg-amber-500/15 px-3 py-1 text-[12px] font-bold text-amber-800 dark:text-amber-200 active:scale-95"
                  >
                    ◐ Nuance da tradução
                  </button>
                )}
              </div>
            )}
            {grammarVerse === n && (
              <div
                className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-dark-text"
                onClick={(e) => e.stopPropagation()}
              >
                {verseGrammar(verse, book.lang).lines.map((line) => (
                  <p key={line.label} className="mt-1 first:mt-0">
                    <span className="font-bold text-amber-800 dark:text-amber-200">{line.label}: </span>
                    {line.text}
                  </p>
                ))}
              </div>
            )}
            {nuance.get(n) && (
              <div
                className="mt-2 rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-dark-text"
                onClick={(e) => e.stopPropagation()}
              >
                {nuance.get(n)?.loading ? (
                  <p className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Conferindo a nuance no original…
                  </p>
                ) : nuance.get(n)?.error ? (
                  <p className="text-destructive">{nuance.get(n)?.error}</p>
                ) : (
                  <>
                    <p className="font-bold text-amber-800 dark:text-amber-200">◐ {nuance.get(n)?.title}</p>
                    <p className="mt-0.5">{nuance.get(n)?.text}</p>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}

      <VersePreviewModal
        target={preview}
        display="targum"
        onClose={() => setPreview(null)}
        onOpenChapter={onOpenVerse}
      />
    </div>
  );
};

export default TargumChapter;
