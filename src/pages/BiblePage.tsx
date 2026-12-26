import { useEffect, useRef, useState, useCallback } from "react";
import { useFontSize } from "@/hooks/useFontSize";
import FontSizeControls from "@/components/FontSizeControls";
import { bibleBooks, type BibleBook } from "@/data/bible";
import {
  getChapter,
  bookNameMap,
  type BibleChapterEpigraph,
  type BibleVerse,
  DEFAULT_VERSION_ID,
  getVersionById,
  searchBible,
  BIBLE_VERSIONS,
} from "@/services/bibleApi";
import { isRedLetterVerse } from "@/data/redLetterVerses";
import { ChevronLeft, Search, BookmarkPlus, Share2, Loader2, ImageIcon, X, Palette, Ban, ChevronDown, GitCompareArrows, Monitor, Settings, StickyNote, Sparkles, ArrowRight, BookOpen } from "lucide-react";
import { parseBibleReference, normalizeSearchText } from "@/lib/bibleSearch";
import { verifySmartVerses, type SmartVerse } from "@/lib/smartSearchVerify";
import { supabase } from "@/integrations/supabase/client";
import { useLocalStorage, type SavedVerse, type ReadingProgress, type StreakData, type HighlightedVerse, updateStreak } from "@/hooks/useLocalStorage";
import { toast } from "sonner";
import BibleEpigraph from "@/components/BibleEpigraph";
import BibleVersionPicker from "@/components/BibleVersionPicker";
import VerseImageGenerator from "@/components/VerseImageGenerator";
import VerseCompare from "@/components/VerseCompare";
import TargumChapter, { type TargumShareVerse } from "@/components/TargumChapter";
import ShareMenu from "@/components/ShareMenu";
import ExegetAI from "@/components/ExegetAI";
import AIChapterSummary from "@/components/ai/AIChapterSummary";
import AIConnections from "@/components/ai/AIConnections";
import AIWordMeaning from "@/components/ai/AIWordMeaning";
import AITimeline from "@/components/ai/AITimeline";
import PageHead from "@/components/PageHead";
import { createShortVerseLink } from "@/lib/verseShare";
import { trackEvent } from "@/lib/analytics";
import { useAIFeatures } from "@/hooks/useAIFeatures";
import { useAppFeatures } from "@/hooks/useAppFeatures";
import PresentationMode from "@/components/PresentationMode";
import AudioBible from "@/components/AudioBible";
import PersonalNotes from "@/components/PersonalNotes";
import { useBackHandler } from "@/hooks/useBackHandler";
import { useStepHistory } from "@/hooks/useStepHistory";
import {
  booksStep,
  chaptersStep,
  versesStep,
  readingStep,
  parseBibliaStep,
  parseVersesParam,
  seedChainForBibliaStep,
  serializeBibliaStep,
  type BibliaStep,
} from "@/lib/bibliaSteps";
import ScheduleDailyVerseButton from "@/components/ScheduleDailyVerseButton";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const APP_URL = window.location.origin;

const HIGHLIGHT_COLORS = [
  { name: "Amarelo", value: "#fbbf24" },
  { name: "Verde", value: "#34d399" },
  { name: "Azul", value: "#60a5fa" },
  { name: "Rosa", value: "#f472b6" },
  { name: "Roxo", value: "#a78bfa" },
  { name: "Laranja", value: "#fb923c" },
];

const findBibleBookByAbbrev = (bookAbbrev: string) =>
  bibleBooks.find((book) => book.apiAbbrev === bookAbbrev || book.abbrev === bookAbbrev);

/**
 * Passo inicial a partir da URL, para deep-link/recarregar já abrir no
 * capítulo sem piscar a lista de livros. Passo inválido (livro que não
 * existe, capítulo fora do livro) cai na lista de livros e a URL é
 * limpa no efeito de entrada.
 */
const initialBibliaStep = (): BibliaStep => {
  const step = parseBibliaStep(new URLSearchParams(window.location.search));
  if (step.kind === "books") return step;
  const book = findBibleBookByAbbrev(step.book);
  if (!book) return booksStep();
  if (step.kind !== "chapters" && step.chapter > book.chapters) {
    return chaptersStep(book.apiAbbrev);
  }
  if (step.kind === "chapters") return chaptersStep(book.apiAbbrev);
  if (step.kind === "verses") return versesStep(book.apiAbbrev, step.chapter);
  return readingStep(book.apiAbbrev, step.chapter, step.verse, step.verses);
};

const BiblePage = () => {
  const { features: aiFeatures } = useAIFeatures();
  const { features: appFeatures } = useAppFeatures();
  const { isAdmin, isAuxiliar } = useIsAdmin();
  const [showPresentation, setShowPresentation] = useState(false);
  const [readingMode, setReadingMode] = useState(false);
  // Modo Targum: capítulo inteiro no original (hebraico/grego) com
  // transliteração e tradução fiel. Link compartilhado chega com
  // &targum=1 e abre já ligado.
  const [targumMode, setTargumMode] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("targum") === "1",
  );
  const targumAnchorRef = useRef<{ verse: number | null; scrollY: number } | null>(null);

  // Modo leitura: esconde a navegação inferior (foco total) enquanto ativo.
  useEffect(() => {
    document.body.classList.toggle("reading-mode", readingMode);
    return () => document.body.classList.remove("reading-mode");
  }, [readingMode]);
  const { fontSize, increase: incFont, decrease: decFont, canIncrease: canIncFont, canDecrease: canDecFont } = useFontSize();
  // Navegação por passos com URL (livros -> capítulos -> versículos
  // -> leitura), no
  // mesmo padrão da Biblioteca de Estudos: a URL é a fonte da verdade,
  // avançar empilha e o voltar anda exatamente um passo.
  const { step, go, goChain, seed, replace, back, locationState } = useStepHistory({
    parse: parseBibliaStep,
    serialize: serializeBibliaStep,
  });
  const [initialStep] = useState<BibliaStep>(initialBibliaStep);
  const initialBook =
    initialStep.kind === "books" ? null : findBibleBookByAbbrev(initialStep.book) ?? null;
  const [testament, setTestament] = useState<"VT" | "NT">(initialBook?.testament ?? "VT");
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(initialBook);
  const [selectedChapter, setSelectedChapter] = useState<number | null>(
    initialStep.kind === "verses" || initialStep.kind === "reading"
      ? initialStep.chapter
      : null,
  );
  const [highlightedVerse, setHighlightedVerse] = useState<number | null>(
    initialStep.kind === "reading" ? initialStep.verse : null,
  );
  const [highlightedVerses, setHighlightedVerses] = useState<Set<number>>(
    initialStep.kind === "reading" ? parseVersesParam(initialStep.verses) : new Set(),
  );
  const [search, setSearch] = useState("");
  // Enhanced search state
  const [verseHits, setVerseHits] = useState<{ reference: string; text: string; bookAbbrev: string; chapter: number; verse: number }[]>([]);
  const [verseHitsLoading, setVerseHitsLoading] = useState(false);
  const [otherVersionHits, setOtherVersionHits] = useState<{ versionId: string; results: { reference: string; text: string; bookAbbrev: string; chapter: number; verse: number }[] }[]>([]);
  const [searchingOtherVersions, setSearchingOtherVersions] = useState(false);
  const [smartResults, setSmartResults] = useState<SmartVerse[] | null>(null);
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartError, setSmartError] = useState<string | null>(null);
  const [verses, setVerses] = useState<BibleVerse[]>([]);
  const [epigraphs, setEpigraphs] = useState<BibleChapterEpigraph[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chapterRequestKey, setChapterRequestKey] = useState(0);
  const [imageVerse, setImageVerse] = useState<{ text: string; reference: string; version?: string } | null>(null);
  const [bibleVersion, setBibleVersion] = useLocalStorage<string>("bible-version", DEFAULT_VERSION_ID);
  const [showVersionPicker, setShowVersionPicker] = useState(false);

  // Multi-select state
  const [selectedVerses, setSelectedVerses] = useState<Set<number>>(new Set());
  // Camadas do Modo Targum por versículo (original/transliteração/fiel
  // ou KJA de apoio): compartilhar marcados e ferramentas analisam o
  // Targum completo, não só o texto da versão normal.
  const [targumLayers, setTargumLayers] = useState<Map<number, TargumShareVerse>>(new Map());
  const [targumExpected, setTargumExpected] = useState(0);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [shareMenuText, setShareMenuText] = useState("");

  const [savedVerses, setSavedVerses] = useLocalStorage<SavedVerse[]>("saved-verses", []);
  const [highlights, setHighlights] = useLocalStorage<HighlightedVerse[]>("highlighted-verses", []);
  const [progress, setProgress] = useLocalStorage<ReadingProgress | null>("reading-progress", null);
  const [, setStreak] = useLocalStorage<StreakData>("streak", { current: 0, lastDate: "", history: [] });

  // Native-like back behavior: closes overlays/modals before navigating away.
  useBackHandler(showColorPicker, () => setShowColorPicker(false));
  useBackHandler(showShareMenu, () => setShowShareMenu(false));
  useBackHandler(showCompare, () => setShowCompare(false));
  useBackHandler(showVersionPicker, () => setShowVersionPicker(false));
  useBackHandler(showPresentation, () => setShowPresentation(false));
  useBackHandler(!!imageVerse, () => setImageVerse(null));
  useBackHandler(readingMode, () => setReadingMode(false));
  // Voltar um passo com o Targum ligado só desliga o modo (a leitura
  // continua no capítulo); o próximo voltar anda o passo normal.
  useBackHandler(targumMode, () => setTargumMode(false));

  // A tela segue o passo da URL (avanço, voltar e deep-link passam
  // todos por aqui). Passo inválido volta para a lista de livros.
  const lastTrackedChapterRef = useRef<string>("");
  useEffect(() => {
    if (step.kind === "books") {
      setSelectedBook(null);
      setSelectedChapter(null);
      setHighlightedVerse(null);
      setHighlightedVerses(new Set());
      setVerses([]);
      setEpigraphs([]);
      setSelectedVerses(new Set());
      return;
    }

    const book = findBibleBookByAbbrev(step.book);
    if (!book) {
      replace(booksStep());
      return;
    }
    if (step.kind !== "chapters" && step.chapter > book.chapters) {
      replace(chaptersStep(book.apiAbbrev));
      return;
    }

    setSelectedBook(book);
    setTestament(book.testament);
    setSelectedVerses(new Set());

    if (step.kind === "chapters") {
      setSelectedChapter(null);
      setHighlightedVerse(null);
      setHighlightedVerses(new Set());
      setVerses([]);
      setEpigraphs([]);
      return;
    }

    // Versículos do capítulo e leitura compartilham o capítulo
    // carregado: ir de um para o outro não recarrega o texto.
    setSelectedChapter(step.chapter);
    if (step.kind === "verses") {
      setHighlightedVerse(null);
      setHighlightedVerses(new Set());
      return;
    }

    const parsedVerses = parseVersesParam(step.verses);
    setHighlightedVerses(parsedVerses);
    setHighlightedVerse(step.verse);
    const trackKey = `${book.apiAbbrev}:${step.chapter}`;
    if (lastTrackedChapterRef.current !== trackKey) {
      lastTrackedChapterRef.current = trackKey;
      trackEvent("chapter_view", { book: book.apiAbbrev, chapter: step.chapter });
    }
  }, [step, replace]);

  // Camadas do Targum são do capítulo aberto: trocar de livro/capítulo
  // limpa na hora (nunca compartilhar/analisar camada do capítulo
  // anterior com referência nova).
  useEffect(() => {
    setTargumLayers(new Map());
    setTargumExpected(0);
  }, [selectedBook?.apiAbbrev, selectedChapter]);

  // Entrada na tela: deep-link/recarregar num passo fundo semeia o pai
  // (livros -> capítulos -> versículos -> leitura) para o voltar cair um passo de
  // cada vez; sem parâmetro, "continue lendo" reabre onde parou, já
  // com a pilha semeada. Quem já entrou semeado (state da entrada)
  // não semeia de novo ao recarregar.
  const entryHandledRef = useRef(false);
  useEffect(() => {
    if (entryHandledRef.current) return;
    entryHandledRef.current = true;
    if (locationState?.__stepSeeded) return;

    if (initialStep.kind !== "books") {
      seed(seedChainForBibliaStep(initialStep));
      return;
    }

    if (progress) {
      const book = bibleBooks.find((b) => b.apiAbbrev === progress.bookAbbrev);
      if (book && progress.chapter >= 1 && progress.chapter <= book.chapters) {
        seed(
          seedChainForBibliaStep(
            readingStep(book.apiAbbrev, progress.chapter, progress.verse ?? 1),
          ),
        );
      }
    }
    // Só na entrada; step/progress são os valores iniciais.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset selection when chapter changes
  useEffect(() => {
    setSelectedVerses(new Set());
    setShowColorPicker(false);
  }, [selectedChapter, selectedBook]);

  const normalizedSearch = normalizeSearchText(search);
  const filteredBooks = bibleBooks.filter(
    (book) =>
      book.testament === testament &&
      (normalizedSearch === "" || normalizeSearchText(book.name).includes(normalizedSearch))
  );

  const trimmedSearch = search.trim();
  const isSearching = trimmedSearch.length >= 2;
  const parsedReference = isSearching ? parseBibleReference(trimmedSearch) : null;
  const booksMatchingSearch = isSearching
    ? bibleBooks.filter((book) => normalizeSearchText(book.name).includes(normalizedSearch))
    : [];

  // Reset extras when query changes
  useEffect(() => {
    setOtherVersionHits([]);
    setSmartResults(null);
    setSmartError(null);
  }, [trimmedSearch]);

  // Debounced verse text search on current version
  useEffect(() => {
    if (!isSearching || trimmedSearch.length < 3) {
      setVerseHits([]);
      setVerseHitsLoading(false);
      return;
    }
    let cancelled = false;
    setVerseHitsLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchBible(trimmedSearch, bibleVersion);
        if (!cancelled) setVerseHits(results);
      } catch (e) {
        if (!cancelled) setVerseHits([]);
      } finally {
        if (!cancelled) setVerseHitsLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedSearch, isSearching, bibleVersion]);

  const openReference = useCallback(
    (bookAbbrev: string, chapter: number, verse?: number) => {
      // Não limpa a busca: voltar da leitura cai nos resultados de novo.
      go(readingStep(bookAbbrev, chapter, verse ?? 1), { __stepSeeded: true });
    },
    [go]
  );

  const handleSearchOtherVersions = useCallback(async () => {
    if (searchingOtherVersions || trimmedSearch.length < 3) return;
    setSearchingOtherVersions(true);
    try {
      const others = BIBLE_VERSIONS.filter((v) => v.id !== bibleVersion);
      const results = await Promise.all(
        others.map(async (v) => ({
          versionId: v.id,
          results: await searchBible(trimmedSearch, v.id).catch(() => []),
        }))
      );
      setOtherVersionHits(results.filter((r) => r.results.length > 0));
    } finally {
      setSearchingOtherVersions(false);
    }
  }, [bibleVersion, searchingOtherVersions, trimmedSearch]);

  const handleSmartSearch = useCallback(async () => {
    if (smartLoading || trimmedSearch.length < 2) return;
    setSmartLoading(true);
    setSmartError(null);
    setSmartResults(null);
    try {
      const { data, error } = await supabase.functions.invoke("ai-tools", {
        body: { tool: "semantic-search", text: trimmedSearch },
      });
      if (error) throw error;
      const raw = (data as { result?: string })?.result ?? "[]";
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = [];
      }
      // Some models wrap arrays in { verses: [...] } or { results: [...] }
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { verses?: unknown[] })?.verses)
          ? (parsed as { verses: unknown[] }).verses
          : Array.isArray((parsed as { results?: unknown[] })?.results)
            ? (parsed as { results: unknown[] }).results
            : [];
      // Conferência na Bíblia real: o texto da IA é descartado e trocado
      // pelo versículo de verdade (versão que a pessoa está lendo);
      // referência inventada some da lista (auditoria 26/12, item 4).
      const clean = await verifySmartVerses(arr, (abbrev, chapter) =>
        getChapter(abbrev, chapter, bibleVersion),
      );
      setSmartResults(clean);
    } catch (e) {
      setSmartError(e instanceof Error ? e.message : "Erro ao buscar com IA");
    } finally {
      setSmartLoading(false);
    }
  }, [smartLoading, trimmedSearch, bibleVersion]);

  // Voltar com a busca aberta limpa a busca antes de sair da Bíblia.
  useBackHandler(isSearching && step.kind === "books", () => setSearch(""));

  const versionPickerModal = (
    <BibleVersionPicker
      open={showVersionPicker}
      selectedVersionId={bibleVersion}
      onClose={() => setShowVersionPicker(false)}
      onSelect={(versionId) => {
        setBibleVersion(versionId);
        setShowVersionPicker(false);
      }}
    />
  );

  const isReadingStep = step.kind === "reading";
  const readingVerse = step.kind === "reading" ? step.verse : null;
  // Refs para o carregamento do capítulo ler o passo sem virar
  // dependência dele (versículos -> leitura não recarrega o texto).
  const isReadingStepRef = useRef(isReadingStep);
  isReadingStepRef.current = isReadingStep;
  const readingVerseRef = useRef(readingVerse);
  readingVerseRef.current = readingVerse;

  useEffect(() => {
    if (!selectedBook || !selectedChapter) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    getChapter(selectedBook.apiAbbrev, selectedChapter, bibleVersion)
      .then((data) => {
        if (cancelled) return;
        setVerses(data.verses);
        setEpigraphs(data.epigraphs);
        // Só a leitura marca progresso (a lista de versículos, não):
        // "continue lendo" reabre neste capítulo, descendo a este
        // versículo. O observador de rolagem atualiza o versículo
        // conforme a pessoa lê.
        if (isReadingStepRef.current) {
          setProgress({
            bookAbbrev: selectedBook.apiAbbrev,
            bookName: selectedBook.name,
            chapter: selectedChapter,
            verse: readingVerseRef.current ?? 1,
            lastRead: new Date().toISOString(),
          });
          setStreak((prev) => updateStreak(prev));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError("Não foi possível carregar os versículos. Tente novamente.");
        console.error(err);
        setEpigraphs([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapterRequestKey, selectedBook, selectedChapter, bibleVersion, setProgress, setStreak]);

  useEffect(() => {
    if (!isReadingStep || !highlightedVerse || verses.length === 0 || loading) return;

    const descerAoVersiculo = () => {
      if (highlightedVerse <= 1) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      document.getElementById(`verse-${highlightedVerse}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    };
    const frame = window.requestAnimationFrame(descerAoVersiculo);
    // Reforço único depois que o layout assenta (resumo/áudio acima
    // do texto podem empurrar o versículo para fora do centro).
    const timer = window.setTimeout(descerAoVersiculo, 450);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [isReadingStep, highlightedVerse, loading, verses.length]);

  // Entrar na leitura já marca a posição (não espera o observador):
  // fechar o app logo em seguida ainda reabre neste versículo.
  useEffect(() => {
    if (!isReadingStep || !selectedBook || !selectedChapter) return;
    setProgress({
      bookAbbrev: selectedBook.apiAbbrev,
      bookName: selectedBook.name,
      chapter: selectedChapter,
      verse: readingVerse ?? 1,
      lastRead: new Date().toISOString(),
    });
    // Só ao entrar/trocar de passo de leitura; a rolagem atualiza depois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReadingStep, selectedBook?.apiAbbrev, selectedChapter, readingVerse]);

  // Posição de leitura por versículo: o versículo que cruza o terço
  // superior da tela vira o "último lido" salvo (com debounce), para
  // o "continue lendo" descer até ele na próxima abertura.
  const lastSavedVerseRef = useRef<string>("");
  useEffect(() => {
    if (!isReadingStep || !selectedBook || !selectedChapter || verses.length === 0 || loading) return;
    if (typeof IntersectionObserver === "undefined") return;

    let timer: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => Number(entry.target.id.replace("verse-", "")))
          .filter((n) => Number.isInteger(n) && n > 0)
          .sort((a, b) => a - b);
        if (visible.length === 0) return;
        const verse = visible[0];
        const key = `${selectedBook.apiAbbrev}:${selectedChapter}:${verse}`;
        if (lastSavedVerseRef.current === key) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          lastSavedVerseRef.current = key;
          setProgress({
            bookAbbrev: selectedBook.apiAbbrev,
            bookName: selectedBook.name,
            chapter: selectedChapter,
            verse,
            lastRead: new Date().toISOString(),
          });
        }, 600);
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    verses.forEach((verse) => {
      const el = document.getElementById(`verse-${verse.number}`);
      if (el) observer.observe(el);
    });
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [isReadingStep, selectedBook, selectedChapter, verses, loading, setProgress]);

  const toggleVerseSelection = useCallback((verseNumber: number) => {
    setSelectedVerses((prev) => {
      const next = new Set(prev);
      if (next.has(verseNumber)) {
        next.delete(verseNumber);
      } else {
        next.add(verseNumber);
      }
      return next;
    });
  }, []);

  const targumToolText = useCallback((nums: number[]) =>
    nums
      .map((n) => {
        const layer = targumLayers.get(n);
        if (!layer) return null;
        return `${n} [original] ${layer.original}\n[transliteração] ${layer.transliteration}\n[${layer.fallback ? "KJA de apoio" : "tradução fiel do original"}] ${layer.translation}`;
      })
      .filter(Boolean)
      .join("\n\n"), [targumLayers]);

  // Texto das ferramentas no Targum: só completo (todas as camadas de
  // todos os versículos pedidos). Incompleto = vazio, e a ferramenta
  // avisa para aguardar — nunca analisa a versão normal nem texto
  // parcial em silêncio.
  const targumCompleteText = useCallback((nums: number[]) => {
    if (nums.length === 0 || nums.some((n) => !targumLayers.has(n))) return "";
    return targumToolText(nums);
  }, [targumLayers, targumToolText]);
  const targumChapterNums = useCallback(
    () => [...targumLayers.keys()].sort((a, b) => a - b),
    [targumLayers],
  );
  const targumChapterComplete =
    targumExpected > 0 && targumLayers.size >= targumExpected;
  const targumChapterText = targumChapterComplete
    ? targumCompleteText(targumChapterNums())
    : "";
  const warnTargumIncomplete = useCallback(() => {
    toast.error(
      "Aguarde a tradução fiel terminar neste capítulo para usar esta ferramenta no Modo Targum.",
    );
  }, []);

  const getVerseHighlight = useCallback((verseNumber: number) => {
    if (!selectedBook || !selectedChapter) return undefined;
    const ref = `${selectedBook.name} ${selectedChapter}:${verseNumber}`;
    return highlights.find((h) => h.reference === ref)?.color;
  }, [selectedBook, selectedChapter, highlights]);

  // Build share text from selected verses
  const buildShareContent = useCallback(() => {
    if (!selectedBook || !selectedChapter) return { text: "", reference: "", link: "" };

    const sortedNumbers = Array.from(selectedVerses).sort((a, b) => a - b);
    const selectedTexts = sortedNumbers
      .map((num) => verses.find((v) => v.number === num))
      .filter(Boolean) as BibleVerse[];

    const ranges: string[] = [];
    let rangeStart = sortedNumbers[0];
    let rangeEnd = sortedNumbers[0];

    for (let i = 1; i < sortedNumbers.length; i++) {
      if (sortedNumbers[i] === rangeEnd + 1) {
        rangeEnd = sortedNumbers[i];
      } else {
        ranges.push(rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}-${rangeEnd}`);
        rangeStart = sortedNumbers[i];
        rangeEnd = sortedNumbers[i];
      }
    }
    ranges.push(rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}-${rangeEnd}`);

    const reference = `${selectedBook.name} ${selectedChapter}:${ranges.join(",")}`;
    const content = selectedTexts.map((v) => `${v.number} ${v.text}`).join(" ");
    const linkParams = new URLSearchParams({
      book: selectedBook.apiAbbrev,
      chapter: String(selectedChapter),
      verse: String(sortedNumbers[0]),
      verses: ranges.join(","),
    });
    const link = `${APP_URL}/biblia?${linkParams.toString()}`;

    return { text: content, reference, link };
  }, [selectedBook, selectedChapter, selectedVerses, verses]);

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
  };

  const handleShareSelected = async () => {
    if (targumMode && selectedBook && selectedChapter) {
      const sorted = Array.from(selectedVerses).sort((a, b) => a - b);
      const layers = sorted.map((n) => targumLayers.get(n)).filter(Boolean) as TargumShareVerse[];
      if (layers.length !== sorted.length) {
        // Nunca cair em silêncio para a versão normal nem compartilhar
        // marcados faltando camada: avisa quais faltam.
        const missing = sorted.filter((n) => !targumLayers.has(n));
        toast.error(
          `Ainda falta a tradução do Modo Targum ${missing.length === 1 ? "do versículo" : "dos versículos"} ${missing.join(", ")}. Aguarde terminar para compartilhar nas três camadas.`,
        );
        return;
      }
      if (layers.length > 0) {
        const reference = `${selectedBook.name} ${selectedChapter}:${sorted.join(",")}`;
        const body = layers
          .map((l) => `${l.verse} ${l.original}\n${l.transliteration}\n"${l.translation}"${l.fallback ? " (KJA — tradução de apoio)" : ""}`)
          .join("\n\n");
        const longLink = `${APP_URL}/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}&verse=${sorted[0]}&verses=${sorted.join(",")}&targum=1`;
        const shortLink = await createShortVerseLink({
          bookAbbrev: selectedBook.apiAbbrev,
          chapter: selectedChapter,
          verses: sorted,
          fallbackLong: longLink,
          textSnippet: body.slice(0, 1100),
          bookName: selectedBook.name,
          version: "Targum",
        });
        const shareText = `${reference} — Modo Targum\n\n${body}\n\n📖 Leia no original: ${shortLink}`;
        try {
          if (navigator.share) {
            await navigator.share({ title: `${reference} — Modo Targum`, text: shareText, url: shortLink });
            return;
          }
        } catch (err: any) {
          if (err?.name === "AbortError") return;
        }
        setShareMenuText(shareText);
        setShowShareMenu(true);
        return;
      }
    }
    const { text, reference, link } = buildShareContent();
    if (!reference) return;
    const versionShort = getVersionById(bibleVersion).shortName;
    const sortedNumbers = Array.from(selectedVerses).sort((a, b) => a - b);
    const shortLink = await createShortVerseLink({
      bookAbbrev: selectedBook!.apiAbbrev,
      chapter: selectedChapter!,
      verses: sortedNumbers,
      fallbackLong: link,
      textSnippet: text,
      bookName: selectedBook!.name,
      version: versionShort,
    });
    const shareText = `${reference} (${versionShort})\n\n"${text}"\n\n📖 Leia aqui: ${shortLink}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: reference, text: shareText, url: shortLink });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    setShareMenuText(shareText);
    setShowShareMenu(true);
  };

  const handleSaveSelected = () => {
    if (!selectedBook || !selectedChapter) return;
    const sortedNumbers = Array.from(selectedVerses).sort((a, b) => a - b);

    let addedCount = 0;
    const newSaved = [...savedVerses];

    for (const num of sortedNumbers) {
      const verse = verses.find((v) => v.number === num);
      if (!verse) continue;
      const reference = `${selectedBook.name} ${selectedChapter}:${num}`;
      if (!newSaved.some((s) => s.reference === reference)) {
        newSaved.push({ text: verse.text, reference, savedAt: new Date().toISOString() });
        addedCount++;
      }
    }

    setSavedVerses(newSaved);
    toast(`${addedCount} versículo${addedCount > 1 ? "s" : ""} salvo${addedCount > 1 ? "s" : ""}!`);
    setSelectedVerses(new Set());
  };

  const handleHighlightSelected = (color: string) => {
    if (!selectedBook || !selectedChapter) return;
    const sortedNumbers = Array.from(selectedVerses).sort((a, b) => a - b);

    const newHighlights = [...highlights];
    const newSaved = [...savedVerses];
    let addedCount = 0;

    for (const num of sortedNumbers) {
      const verse = verses.find((v) => v.number === num);
      if (!verse) continue;
      const reference = `${selectedBook.name} ${selectedChapter}:${num}`;

      // Update or add highlight
      const existingIdx = newHighlights.findIndex((h) => h.reference === reference);
      if (existingIdx >= 0) {
        newHighlights[existingIdx] = { reference, color };
      } else {
        newHighlights.push({ reference, color });
      }

      // Also save if not already saved
      if (!newSaved.some((s) => s.reference === reference)) {
        newSaved.push({ text: verse.text, reference, savedAt: new Date().toISOString(), highlightColor: color });
        addedCount++;
      } else {
        // Update highlight color on saved verse
        const savedIdx = newSaved.findIndex((s) => s.reference === reference);
        if (savedIdx >= 0) newSaved[savedIdx] = { ...newSaved[savedIdx], highlightColor: color };
      }
    }

    setHighlights(newHighlights);
    setSavedVerses(newSaved);
    setShowColorPicker(false);
    setSelectedVerses(new Set());
    toast(`${sortedNumbers.length} versículo${sortedNumbers.length > 1 ? "s" : ""} destacado${sortedNumbers.length > 1 ? "s" : ""}!`);
  };

  const handleRemoveHighlight = (verseNumber: number) => {
    if (!selectedBook || !selectedChapter) return;
    const reference = `${selectedBook.name} ${selectedChapter}:${verseNumber}`;
    setHighlights((prev) => prev.filter((h) => h.reference !== reference));
    setSavedVerses((prev) => prev.filter((s) => s.reference !== reference));
  };

  const handleRemoveHighlightSelected = () => {
    if (!selectedBook || !selectedChapter) return;
    const sortedNumbers = Array.from(selectedVerses).sort((a, b) => a - b);

    const refsToRemove = sortedNumbers.map((num) => `${selectedBook.name} ${selectedChapter}:${num}`);
    setHighlights((prev) => prev.filter((h) => !refsToRemove.includes(h.reference)));
    setSavedVerses((prev) => prev.filter((s) => !refsToRemove.includes(s.reference)));

    setShowColorPicker(false);
    setSelectedVerses(new Set());
    toast("Destaque removido!");
  };

  const handleImageSelected = () => {
    if (targumMode && selectedBook && selectedChapter) {
      const sorted = Array.from(selectedVerses).sort((a, b) => a - b);
      const layers = sorted.map((n) => targumLayers.get(n));
      if (layers.some((l) => !l)) {
        warnTargumIncomplete();
        return;
      }
      const reference = `${selectedBook.name} ${selectedChapter}:${sorted.join(",")}`;
      const text = (layers as TargumShareVerse[])
        .map((l) => `${l.original}\n${l.transliteration}\n"${l.translation}"${l.fallback ? " (KJA — tradução de apoio)" : ""}`)
        .join("\n\n");
      setImageVerse({ text, reference, version: "Modo Targum" });
      return;
    }
    const { text, reference } = buildShareContent();
    if (reference) {
      setImageVerse({ text, reference });
    }
  };

  const openPresentation = () => {
    if (targumMode) {
      const nums = selectedVerses.size > 0
        ? Array.from(selectedVerses).sort((a, b) => a - b)
        : targumChapterNums();
      if (!targumChapterComplete && selectedVerses.size === 0) {
        warnTargumIncomplete();
        return;
      }
      if (nums.length === 0 || nums.some((n) => !targumLayers.has(n))) {
        warnTargumIncomplete();
        return;
      }
    }
    setShowPresentation(true);
  };

  const openCompare = () => {
    if (targumMode) {
      const nums = Array.from(selectedVerses).sort((a, b) => a - b);
      if (nums.length === 0 || nums.some((n) => !targumLayers.has(n))) {
        warnTargumIncomplete();
        return;
      }
    }
    setShowCompare(true);
  };

  const handleSaveVerse = (verse: BibleVerse) => {
    if (!selectedBook || !selectedChapter) return;

    const reference = `${selectedBook.name} ${selectedChapter}:${verse.number}`;
    const alreadySaved = savedVerses.some((savedVerse) => savedVerse.reference === reference);

    if (alreadySaved) {
      setSavedVerses((prev) => prev.filter((savedVerse) => savedVerse.reference !== reference));
      handleRemoveHighlight(verse.number);
      toast("Versículo removido dos salvos");
      return;
    }

    setSavedVerses((prev) => [
      ...prev,
      { text: verse.text, reference, savedAt: new Date().toISOString() },
    ]);
    trackEvent("verse_save", { book: selectedBook.apiAbbrev, chapter: selectedChapter, verse: verse.number });
    toast("Versículo salvo!");
  };

  const handleShareVerse = async (verse: BibleVerse) => {
    if (!selectedBook || !selectedChapter) return;
    const reference = `${selectedBook.name} ${selectedChapter}:${verse.number}`;
    trackEvent("verse_share", { book: selectedBook.apiAbbrev, chapter: selectedChapter, verse: verse.number });
    const versionShort = getVersionById(bibleVersion).shortName;
    const longLink = `${APP_URL}/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}&verses=${verse.number}`;
    const shortLink = await createShortVerseLink({
      bookAbbrev: selectedBook.apiAbbrev,
      chapter: selectedChapter,
      verses: [verse.number],
      fallbackLong: longLink,
      textSnippet: verse.text,
      bookName: selectedBook.name,
      version: versionShort,
    });
    const shareText = `${reference} (${versionShort})\n\n"${verse.text}"\n\n📖 Leia aqui: ${shortLink}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: reference, text: shareText, url: shortLink });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    setShareMenuText(shareText);
    setShowShareMenu(true);
  };

  // Liga/desliga o Modo Targum mantendo a posição: guarda o versículo que
  // está no topo da tela e rola até ele no outro modo.
  const toggleTargumMode = () => {
    let anchorVerse: number | null = null;
    document.querySelectorAll('[id^="verse-"]').forEach((el) => {
      const n = Number(el.id.replace("verse-", ""));
      if (Number.isInteger(n) && el.getBoundingClientRect().top <= 180) {
        anchorVerse = n;
      }
    });
    targumAnchorRef.current = { verse: anchorVerse, scrollY: window.scrollY };
    setSelectedVerses(new Set());
    setTargumMode((on) => !on);
  };

  useEffect(() => {
    const anchor = targumAnchorRef.current;
    if (!anchor) return;
    targumAnchorRef.current = null;
    const restore = () => {
      const el = anchor.verse
        ? document.getElementById(`verse-${anchor.verse}`)
        : null;
      if (el) {
        window.scrollTo({
          top: el.getBoundingClientRect().top + window.scrollY - 140,
        });
      } else {
        window.scrollTo({ top: anchor.scrollY });
      }
    };
    const frame = window.requestAnimationFrame(restore);
    const timer = window.setTimeout(restore, 350);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [targumMode]);

  // Compartilhar no Modo Targum: as três camadas + referência + link
  // curto próprio (version="Targum" => preview do Targum e abertura já
  // no original, via /v/ existente).
  const handleShareTargumVerse = async (share: TargumShareVerse) => {
    if (!selectedBook || !selectedChapter) return;
    const reference = `${selectedBook.name} ${selectedChapter}:${share.verse}`;
    trackEvent("verse_share", {
      book: selectedBook.apiAbbrev,
      chapter: selectedChapter,
      verse: share.verse,
    });
    const longLink = `${APP_URL}/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}&verse=${share.verse}&verses=${share.verse}&targum=1`;
    const snippet =
      `${share.original}\n${share.transliteration}\n${share.translation}`.slice(0, 1100);
    const shortLink = await createShortVerseLink({
      bookAbbrev: selectedBook.apiAbbrev,
      chapter: selectedChapter,
      verses: [share.verse],
      fallbackLong: longLink,
      textSnippet: snippet,
      bookName: selectedBook.name,
      version: "Targum",
    });
    const shareText =
      `${reference} — Modo Targum\n\n${share.original}\n${share.transliteration}\n\n` +
      `"${share.translation}"${share.fallback ? " (KJA — tradução de apoio)" : ""}\n\n📖 Leia no original: ${shortLink}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${reference} — Modo Targum`,
          text: shareText,
          url: shortLink,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    setShareMenuText(shareText);
    setShowShareMenu(true);
  };

  const isVerseSaved = (verse: BibleVerse) => {
    if (!selectedBook || !selectedChapter) return false;
    const reference = `${selectedBook.name} ${selectedChapter}:${verse.number}`;
    return savedVerses.some((savedVerse) => savedVerse.reference === reference);
  };

  // ── Leitura do capítulo (descendo ao versículo do passo) ──
  if (step.kind === "reading" && selectedBook && selectedChapter) {
    const hasSelection = selectedVerses.size > 0;

    const currentVersion = getVersionById(bibleVersion);

    // Build dynamic meta if user is viewing highlighted verses
    const highlightedList = highlightedVerses.size > 0
      ? Array.from(highlightedVerses).sort((a, b) => a - b)
      : highlightedVerse
        ? [highlightedVerse]
        : [];
    const highlightedTexts = highlightedList
      .map((n) => verses.find((v) => v.number === n)?.text)
      .filter(Boolean) as string[];
    const metaVerseLabel = highlightedList.length
      ? `${selectedBook.name} ${selectedChapter}:${highlightedList[0]}${
          highlightedList.length > 1 ? `-${highlightedList[highlightedList.length - 1]}` : ""
        }`
      : null;
    const metaTitle = metaVerseLabel
      ? `${metaVerseLabel} — A Bíblia do Atalaia`
      : `${selectedBook.name} ${selectedChapter} — Bíblia do Atalaia`;
    const metaDesc = highlightedTexts.length
      ? `"${highlightedTexts.join(" ").slice(0, 200)}${highlightedTexts.join(" ").length > 200 ? "…" : ""}" — ${currentVersion.shortName}`
      : `Leia ${selectedBook.name} capítulo ${selectedChapter} na versão ${currentVersion.shortName}, com destaques, notas e compartilhamento.`;
    const metaPath = highlightedVerses.size > 0
      ? `/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}&verses=${highlightedList.join(",")}`
      : `/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}&verse=${highlightedVerse ?? 1}`;

    return (
      <div className="pb-20 min-h-screen">
        <PageHead
          title={metaTitle}
          description={metaDesc}
          path={metaPath}
          type="article"
          breadcrumbs={[
            { name: "Início", path: "/" },
            { name: "Bíblia", path: "/biblia" },
            { name: `${selectedBook.name} ${selectedChapter}`, path: metaPath },
          ]}
          jsonLd={{
            "@context": "https://schema.org",
            "@type": "Article",
            headline: `${selectedBook.name} ${selectedChapter}${metaVerseLabel ? ` — ${metaVerseLabel}` : ""}`,
            inLanguage: "pt-BR",
            isPartOf: {
              "@type": "Book",
              name: selectedBook.name,
              inLanguage: "pt-BR",
              bookEdition: currentVersion.shortName,
            },
            publisher: {
              "@type": "Organization",
              name: "A Bíblia do Atalaia",
            },
            about: `${selectedBook.name} ${selectedChapter}`,
          }}
        />
        <header className={`px-5 pt-12 pb-4 flex items-center gap-3 sticky top-0 bg-dark-bg/95 backdrop-blur-sm z-10 max-w-6xl mx-auto w-full border-b border-[hsl(var(--dark-card-hover))] lg:px-8 lg:pt-8 ${readingMode ? "hidden" : ""}`}>
          <button
            onClick={back}
            className="w-9 h-9 rounded-full bg-dark-card border border-white/10 flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex flex-col flex-1 min-w-0">
            <h1 className="font-scripture text-xl font-semibold truncate">
              {selectedBook.name} {selectedChapter}
            </h1>
            <p className="text-[10px] text-dark-muted font-medium uppercase tracking-wider">
              {verses.length} Versículos disponíveis
            </p>
          </div>
          {hasSelection ? (
            <div className="flex items-center gap-1">
              <span className="text-xs text-primary font-semibold mr-1">
                {selectedVerses.size}
              </span>
              <button
                onClick={() => setSelectedVerses(new Set())}
                className="w-8 h-8 rounded-full bg-dark-card border border-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2" data-tour="bible-header-tools">
              <button
                onClick={() => setReadingMode(true)}
                className="w-8 h-8 rounded-full bg-amber-600/15 border border-amber-600/30 text-amber-700 dark:bg-amber-400/15 dark:border-amber-400/30 dark:text-amber-300 flex items-center justify-center"
                title="Modo leitura"
                aria-label="Modo leitura"
              >
                <BookOpen className="w-4 h-4" />
              </button>
              {appFeatures.presentation_mode && (
                <button
                  onClick={openPresentation}
                  data-tour="bible-presentation"
                  className="hidden lg:flex w-8 h-8 rounded-full bg-dark-card border border-white/10 items-center justify-center"
                  title="Modo Apresentação"
                >
                  <Monitor className="w-4 h-4" />
                </button>
              )}
              <div data-tour="bible-fontsize">
                <FontSizeControls fontSize={fontSize} canIncrease={canIncFont} canDecrease={canDecFont} onIncrease={incFont} onDecrease={decFont} />
              </div>
              {/* No Modo Targum não há seletor de versão: a tradução é a
                  fiel nossa (KJA só de apoio). Volta ao sair do modo. */}
              {!targumMode && (
                <button
                  onClick={() => setShowVersionPicker(true)}
                  data-tour="bible-version"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-dark-card border border-white/10 text-xs font-semibold"
                >
                  {currentVersion.shortName}
                  <ChevronDown className="w-3 h-3 text-dark-muted" />
                </button>
              )}
            </div>
          )}
        </header>

        {/* Controles da leitura: pílula do Modo Targum (capítulo inteiro,
            sem selecionar versículo; acende dourado ligado) */}
        {!readingMode && (
          <div className="px-5 pt-3 max-w-6xl mx-auto w-full lg:px-8 flex items-center gap-3 flex-wrap">
            <button
              onClick={toggleTargumMode}
              aria-pressed={targumMode}
              title="Ler o capítulo no texto original, com transliteração e tradução fiel"
              className={
                targumMode
                  ? "inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-amber-400 border border-amber-500 text-black text-sm font-bold shadow-[0_6px_24px_-8px_rgba(251,191,36,0.8)] active:scale-95 transition"
                  : "inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-dark-card border border-amber-600/40 text-amber-700 dark:text-amber-300 text-sm font-semibold active:scale-95 transition"
              }
            >
              <span aria-hidden="true" className="text-base leading-none">א</span>
              Modo Targum
            </button>
            {targumMode && (
              <span className="text-xs text-dark-muted">
                Original + transliteração + tradução fiel — toque de novo para
                voltar à leitura normal.
              </span>
            )}
          </div>
        )}

        {/* Botão flutuante para sair do modo leitura */}
        {readingMode && (
          <button
            onClick={() => setReadingMode(false)}
            className="fixed bottom-24 right-5 lg:bottom-6 lg:right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-full bg-amber-400 text-black text-sm font-bold shadow-[0_8px_30px_-8px_rgba(251,191,36,0.6)] active:scale-95 transition animate-fade-up"
          >
            <X className="w-4 h-4" /> Sair do modo leitura
          </button>
        )}

        {/* Floating action bar */}
        {hasSelection && (
          <div className="sticky top-[72px] z-10 mx-4 mb-2 lg:max-w-3xl lg:mx-auto" data-tour="bible-action-bar">
            <div
              className="relative rounded-3xl overflow-hidden animate-fade-up"
              style={{
                background:
                  "linear-gradient(160deg, hsl(var(--dark-card)) 0%, hsl(var(--dark-bg)) 100%)",
                boxShadow:
                  "0 20px 50px -20px hsl(var(--primary) / 0.35), 0 0 0 1px hsl(var(--primary) / 0.15) inset",
              }}
            >
              {/* Soft glow accent */}
              <div
                className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-32 rounded-full blur-3xl opacity-40"
                style={{ background: "hsl(var(--primary) / 0.5)" }}
              />
              <div className="relative flex items-center justify-between px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-flex items-center justify-center min-w-7 h-7 px-2 rounded-full text-primary-foreground text-xs font-bold shadow-md"
                    style={{
                      background:
                        "linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(var(--primary) / 0.75) 100%)",
                      boxShadow: "0 4px 12px hsl(var(--primary) / 0.4)",
                    }}
                  >
                    {selectedVerses.size}
                  </span>
                  <span className="text-[13px] font-semibold text-dark-text">
                    versículo{selectedVerses.size !== 1 ? "s" : ""} selecionado{selectedVerses.size !== 1 ? "s" : ""}
                  </span>
                </div>
                <button
                  onClick={() => setSelectedVerses(new Set())}
                  className="h-8 w-8 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 transition-all flex items-center justify-center border border-white/10"
                  title="Limpar seleção"
                  aria-label="Limpar seleção"
                >
                  <X className="w-4 h-4 text-foreground/80" />
                </button>
              </div>
              <div className="relative px-3 pb-3 pt-1 lg:px-5 lg:pb-5">
                <div className="flex flex-wrap items-start justify-center gap-2 lg:gap-4">
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <button onClick={() => setShowColorPicker(!showColorPicker)} data-tour="bible-action-color" title="Destacar" aria-label="Destacar" className="h-11 w-11 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 transition-all flex items-center justify-center">
                      <Palette className="w-[18px] h-[18px] text-primary" />
                    </button>
                    <span className="hidden lg:inline text-[10px] font-medium text-dark-text">Destacar</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <button onClick={handleShareSelected} data-tour="bible-action-share" title="Compartilhar" aria-label="Compartilhar" className="h-11 w-11 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 transition-all flex items-center justify-center">
                      <Share2 className="w-[18px] h-[18px] text-primary" />
                    </button>
                    <span className="hidden lg:inline text-[10px] font-medium text-dark-text">Compartilhar</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <button onClick={handleImageSelected} data-tour="bible-action-image" title="Gerar imagem" aria-label="Gerar imagem" className="h-11 w-11 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 transition-all flex items-center justify-center">
                      <ImageIcon className="w-[18px] h-[18px] text-primary" />
                    </button>
                    <span className="hidden lg:inline text-[10px] font-medium text-dark-text">Imagem</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <button onClick={openCompare} data-tour="bible-action-compare" title="Comparar versões" aria-label="Comparar versões" className="h-11 w-11 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 transition-all flex items-center justify-center">
                      <GitCompareArrows className="w-[18px] h-[18px] text-primary" />
                    </button>
                    <span className="hidden lg:inline text-[10px] font-medium text-dark-text">Comparar</span>
                  </div>
                  {appFeatures.presentation_mode && (
                    <div className="hidden lg:flex flex-col items-center gap-1 shrink-0">
                      <button onClick={openPresentation} title="Modo Apresentação" aria-label="Modo Apresentação" className="h-11 w-11 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 transition-all flex items-center justify-center">
                        <Monitor className="w-[18px] h-[18px] text-primary" />
                      </button>
                      <span className="hidden lg:inline text-[10px] font-medium text-dark-text">Apresentar</span>
                    </div>
                  )}
                  {/* Anotações — exclusivo desktop */}
                  {appFeatures.personal_notes && (
                    <div className="hidden lg:flex">
                      <PersonalNotes
                        bookAbbrev={selectedBook.apiAbbrev}
                        chapter={selectedChapter}
                        verse={Array.from(selectedVerses).sort((a, b) => a - b)[0]}
                        enabled={appFeatures.personal_notes}
                        variant="action-bar"
                        label="Anotações"
                      />
                    </div>
                  )}
                  {(() => {
                    const sortedSel = Array.from(selectedVerses).sort((a, b) => a - b);
                    const selTexts = sortedSel.map((n) => verses.find((v) => v.number === n)).filter(Boolean) as BibleVerse[];
                    const selRanges: string[] = [];
                    let s = sortedSel[0], e = sortedSel[0];
                    for (let i = 1; i < sortedSel.length; i++) {
                      if (sortedSel[i] === e + 1) { e = sortedSel[i]; }
                      else { selRanges.push(s === e ? `${s}` : `${s}-${e}`); s = e = sortedSel[i]; }
                    }
                    selRanges.push(s === e ? `${s}` : `${s}-${e}`);
                    const selRef = `${selectedBook.name} ${selectedChapter}:${selRanges.join(",")}`;
                    const selText = targumMode
                      ? targumCompleteText(sortedSel)
                      : selTexts.map((v) => `${v.number} ${v.text}`).join("\n");
                    return (
                      <>
                        <AIConnections
                          reference={selRef}
                          text={selText}
                          enabled={aiFeatures.connections}
                          label="Conexões"
                          targumMode={targumMode}
                          versionId={bibleVersion}
                          versionLabel={getVersionById(bibleVersion).shortName}
                          onOpenChapter={(abbrev, ch, v) => go(readingStep(abbrev, ch, v))}
                        />
                        <AIWordMeaning reference={selRef} text={selText} enabled={aiFeatures.word_meaning} label="Significado" />
                        <AITimeline reference={selRef} text={selText} enabled={aiFeatures.timeline} label="Linha do Tempo" />
                        {(isAdmin || isAuxiliar) && selText && (
                          <ScheduleDailyVerseButton
                            reference={selRef}
                            text={selText}
                            label="Agendar"
                          />
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Color picker */}
            {showColorPicker && (
              <div
                className="mt-2 rounded-3xl p-5 animate-fade-up relative overflow-hidden"
                style={{
                  background:
                    "linear-gradient(160deg, hsl(var(--dark-card)) 0%, hsl(var(--dark-bg)) 100%)",
                  boxShadow:
                    "0 20px 50px -20px rgba(0,0,0,0.6), 0 0 0 1px hsl(var(--primary) / 0.15) inset",
                }}
              >
                <p className="text-[11px] uppercase tracking-wider text-dark-muted font-bold mb-4 text-center">
                  Escolha uma cor para destacar
                </p>
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-7">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button
                      key={c.value}
                      onClick={() => handleHighlightSelected(c.value)}
                      className="group flex flex-col items-center gap-1.5 active:scale-90 transition-all"
                      title={c.name}
                      aria-label={c.name}
                    >
                      <span
                        className="w-11 h-11 rounded-full flex items-center justify-center ring-2 ring-white/10 group-hover:ring-white/40 transition-all"
                        style={{
                          background: `linear-gradient(135deg, ${c.value} 0%, ${c.value}cc 100%)`,
                          boxShadow: `0 6px 20px ${c.value}66, inset 0 1px 0 rgba(255,255,255,0.35)`,
                        }}
                      />
                      <span className="text-[10px] text-dark-muted font-medium">{c.name}</span>
                    </button>
                  ))}
                  <button
                    onClick={handleRemoveHighlightSelected}
                    className="group flex flex-col items-center gap-1.5 active:scale-90 transition-all"
                    title="Remover destaque"
                    aria-label="Remover destaque"
                  >
                    <span className="w-11 h-11 rounded-full bg-white/5 border border-dashed border-white/20 flex items-center justify-center group-hover:border-white/40 transition-all">
                      <Ban className="w-5 h-5 text-dark-muted" />
                    </span>
                    <span className="text-[10px] text-dark-muted font-medium">Remover</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Audio Bible */}
        {!loading && !error && verses.length > 0 && (
          <AudioBible
            verses={targumMode
              ? (selectedVerses.size > 0
                  ? [...selectedVerses].some((n) => !targumLayers.has(n))
                    ? []
                    : Array.from(selectedVerses).sort((a, b) => a - b)
                  : targumChapterComplete
                    ? targumChapterNums()
                    : []
                )
                  .map((n) => targumLayers.get(n))
                  .filter(Boolean)
                  .map((l) => ({ number: (l as TargumShareVerse).verse, text: (l as TargumShareVerse).translation }))
              : verses}
            selectedVerses={targumMode ? undefined : selectedVerses}
            bookName={selectedBook.name}
            chapter={selectedChapter}
            enabled={appFeatures.audio_bible}
            textScope={targumMode ? "targum" : "versao"}
            label={targumMode ? "Ouvir tradução fiel (IA)" : undefined}
          />
        )}

        {/* AI Chapter Summary */}
        {!loading && !error && verses.length > 0 && (
          <AIChapterSummary
            bookName={selectedBook.name}
            chapter={selectedChapter}
            text={targumMode
              ? targumChapterText
              : verses.map((v) => `${v.number} ${v.text}`).join("\n")}
            enabled={aiFeatures.summary}
            targumMode={targumMode}
          />
        )}

        <div className="px-5 py-4 max-w-6xl mx-auto lg:grid lg:grid-cols-[1fr_320px] lg:gap-8 lg:px-8">
          <div className="space-y-4">
          {highlightedVerses.size > 0 && !loading && !error && !hasSelection && (
            <div className="mb-4 bg-primary/10 rounded-xl px-4 py-3">
              <p className="text-xs text-primary font-semibold">
                Versículos em destaque: {Array.from(highlightedVerses).sort((a, b) => a - b).join(", ")}
              </p>
            </div>
          )}

          {!loading && !error && verses.length > 0 && !currentVersion.supportsEpigraphs && (
            <div className="mb-4 rounded-xl border border-dark-card bg-dark-card/60 px-4 py-3">
              <p className="text-xs text-dark-muted">
                A edicao {currentVersion.shortName} disponivel aqui nao inclui epigrafes no arquivo fonte.
              </p>
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          )}

          {error && (
            <div className="text-center py-16">
              <p className="text-sm text-destructive mb-4">{error}</p>
              <button
                onClick={() => setChapterRequestKey((value) => value + 1)}
                className="text-primary text-sm font-semibold"
              >
                Tentar novamente
              </button>
            </div>
          )}

            {!loading && !error && verses.length > 0 && (
            <>
            {/* Número do capítulo em destaque — reanima a cada capítulo */}
            <div key={`${selectedBook.apiAbbrev}-${selectedChapter}`} className="animate-fade-up flex items-end gap-4 pt-2 pb-5">
              <span className="font-scripture text-7xl font-semibold leading-none text-amber-700 dark:text-amber-400/90 select-none">
                {selectedChapter}
              </span>
              <div className="pb-1">
                <p className="font-scripture text-xl font-semibold leading-tight">{selectedBook.name}</p>
                <p className="text-xs text-dark-muted mt-0.5">{verses.length} versículos</p>
              </div>
            </div>
            {targumMode ? (
              <TargumChapter
                key={`${selectedBook.apiAbbrev}-${selectedChapter}`}
                bookAbbrev={selectedBook.apiAbbrev}
                bookName={selectedBook.name}
                chapter={selectedChapter}
                appVerseNumbers={verses.map((v) => v.number)}
                onShareVerse={handleShareTargumVerse}
                selectedVerses={selectedVerses}
                highlightColors={
                  new Map(
                    highlights
                      .filter((h) =>
                        h.reference.startsWith(
                          `${selectedBook.name} ${selectedChapter}:`,
                        ),
                      )
                      .map((h) => [
                        Number(h.reference.split(":").pop()),
                        h.color,
                      ]),
                  )
                }
                onToggleVerse={toggleVerseSelection}
                onShareDataChange={(data, expected) => {
                  setTargumLayers(data);
                  setTargumExpected(expected);
                }}
                onOpenVerse={(abbrev, ch, v) => go(readingStep(abbrev, ch, v))}
              />
            ) : (
            <div className="space-y-1 animate-fade-in">
              {verses.map((verse) => {
                const verseEpigraphs = epigraphs.filter((epigraph) => epigraph.displayVerse === verse.number);
                const isUrlHighlighted =
                  !hasSelection &&
                  (highlightedVerse === verse.number || highlightedVerses.has(verse.number));
                const isSelected = selectedVerses.has(verse.number);
                const highlightColor = getVerseHighlight(verse.number);
                const isRedLetter = isRedLetterVerse(selectedBook.apiAbbrev, selectedChapter, verse.number);

                return (
                  <div key={verse.number}>
                    {verseEpigraphs.map((epigraph) => (
                      <BibleEpigraph
                        key={`${epigraph.title}-${epigraph.start.chapter}-${epigraph.start.verse}`}
                        title={epigraph.title}
                        continuesFromPreviousChapter={epigraph.continuesFromPreviousChapter}
                      />
                    ))}
                    <VerseRow
                      verse={verse}
                      fontSize={fontSize}
                      isHighlighted={isUrlHighlighted}
                      isSelected={isSelected}
                      highlightColor={highlightColor}
                      isRedLetter={isRedLetter}
                      isSaved={isVerseSaved(verse)}
                      onTap={toggleVerseSelection}
                      onSave={handleSaveVerse}
                      onShare={handleShareVerse}
                      onImage={(v) => {
                        if (!selectedBook || !selectedChapter) return;
                        setImageVerse({
                          text: v.text,
                          reference: `${selectedBook.name} ${selectedChapter}:${v.number}`,
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
            )}
            </>
            )}

            {!loading && verses.length > 0 && (
            <div className="flex items-center justify-between mt-10 pt-6 border-t border-dark-card">
              <button
                onClick={() => {
                  if (selectedChapter <= 1) return;
                  // Capítulo anterior entra como passo novo completo
                  // (versículos -> leitura no versículo 1): o voltar
                  // anda leitura -> versículos deste capítulo ->
                  // leitura do capítulo de onde veio, um por vez.
                  goChain([
                    versesStep(selectedBook.apiAbbrev, selectedChapter - 1),
                    readingStep(selectedBook.apiAbbrev, selectedChapter - 1, 1),
                  ]);
                }}
                disabled={selectedChapter <= 1}
                className="text-sm font-semibold text-primary disabled:opacity-30"
              >
                ← Capítulo {selectedChapter - 1}
              </button>
              <button
                onClick={() => {
                  if (selectedChapter >= selectedBook.chapters) return;
                  goChain([
                    versesStep(selectedBook.apiAbbrev, selectedChapter + 1),
                    readingStep(selectedBook.apiAbbrev, selectedChapter + 1, 1),
                  ]);
                }}
                disabled={selectedChapter >= selectedBook.chapters}
                className="text-sm font-semibold text-primary disabled:opacity-30"
              >
                Capítulo {selectedChapter + 1} →
              </button>
            </div>
            )}
          </div>

          {/* Desktop Sidebar Tools */}
          {!loading && verses.length > 0 && (
            <aside className="hidden lg:block space-y-6 sticky top-24 self-start">
              <div className="bg-dark-card rounded-2xl p-5 border border-white/5">
                <h3 className="text-sm font-bold mb-4 flex items-center gap-2">
                  <Settings className="w-4 h-4 text-primary" /> Opções de Estudo
                </h3>
                <div className="space-y-3">
                  {!targumMode && (
                    <button
                      onClick={() => setShowVersionPicker(true)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-dark-bg hover:bg-dark-card-hover transition-colors text-xs font-semibold"
                    >
                      <span>Versão: {currentVersion.shortName}</span>
                      <ChevronDown className="w-4 h-4 opacity-40" />
                    </button>
                  )}
                  <div className="p-3 rounded-xl bg-dark-bg">
                    <p className="text-[10px] uppercase tracking-wider text-dark-muted mb-2">Tamanho da Fonte</p>
                    <FontSizeControls fontSize={fontSize} canIncrease={canIncFont} canDecrease={canDecFont} onIncrease={incFont} onDecrease={decFont} />
                  </div>
                </div>
              </div>
              <div className="bg-dark-card rounded-2xl p-5 border border-white/5">
                <h3 className="text-sm font-bold mb-4 flex items-center gap-2 text-dark-text">
                  <StickyNote className="w-4 h-4 text-yellow-500" /> Suas Anotações
                </h3>
                <PersonalNotes
                  bookAbbrev={selectedBook.apiAbbrev}
                  chapter={selectedChapter}
                  enabled={appFeatures.personal_notes}
                  variant="inline"
                />
              </div>
            </aside>
          )}
        </div>

        {imageVerse && (
          <VerseImageGenerator
            text={imageVerse.text}
            reference={imageVerse.reference}
            version={imageVerse.version ?? getVersionById(bibleVersion).shortName}
            open={!!imageVerse}
            onClose={() => setImageVerse(null)}
          />
        )}
        {showCompare && selectedBook && selectedChapter && (
          <VerseCompare
            open={showCompare}
            onClose={() => setShowCompare(false)}
            bookAbbrev={selectedBook.apiAbbrev}
            bookName={selectedBook.name}
            chapter={selectedChapter}
            verseNumbers={[...selectedVerses].sort((a, b) => a - b)}
            currentVersionId={bibleVersion}
            targumLayers={targumMode ? targumLayers : undefined}
          />
        )}
        {versionPickerModal}
        <ShareMenu text={shareMenuText} open={showShareMenu} onClose={() => setShowShareMenu(false)} />
        {!loading && verses.length > 0 && selectedBook && selectedChapter && (() => {
          const sortedSel = Array.from(selectedVerses).sort((a, b) => a - b);
          const hasSelection = sortedSel.length > 0;
          const targetVerses = hasSelection
            ? sortedSel.map((n) => verses.find((v) => v.number === n)).filter(Boolean) as BibleVerse[]
            : verses;
          const ranges: string[] = [];
          if (hasSelection) {
            let start = sortedSel[0], end = sortedSel[0];
            for (let i = 1; i < sortedSel.length; i++) {
              if (sortedSel[i] === end + 1) { end = sortedSel[i]; }
              else { ranges.push(start === end ? `${start}` : `${start}-${end}`); start = end = sortedSel[i]; }
            }
            ranges.push(start === end ? `${start}` : `${start}-${end}`);
          }
          const ref = hasSelection
            ? `${selectedBook.name} ${selectedChapter}:${ranges.join(",")}`
            : `${selectedBook.name} ${selectedChapter}`;
          return aiFeatures.exegetai ? (
              <ExegetAI
                reference={ref}
                text={targumMode
                  ? hasSelection
                    ? targumCompleteText(sortedSel)
                    : targumChapterText
                  : targetVerses.map((v) => `${v.number} ${v.text}`).join("\n")}
                version={targumMode ? "Targum (original + transliteração + tradução fiel)" : getVersionById(bibleVersion).shortName}
                targumMode={targumMode}
              />
            ) : null;
        })()}
        {showPresentation && selectedBook && selectedChapter && (
          <PresentationMode
            verses={targumMode
              ? targumChapterNums().map((n) => {
                  const l = targumLayers.get(n)!;
                  return {
                    number: n,
                    text: `${l.original}\n${l.transliteration}\n"${l.translation}"${l.fallback ? " (KJA — tradução de apoio)" : ""}`,
                  };
                })
              : verses}
            bookName={selectedBook.name}
            chapter={selectedChapter}
            selectedVerses={selectedVerses.size > 0 ? selectedVerses : undefined}
            onClose={() => setShowPresentation(false)}
          />
        )}
      </div>
    );
  }

  // ── Versículos do capítulo (livro -> capítulo -> versículo) ──
  if (step.kind === "verses" && selectedBook && selectedChapter) {
    const lastReadVerse =
      progress &&
      progress.bookAbbrev === selectedBook.apiAbbrev &&
      progress.chapter === selectedChapter
        ? progress.verse ?? null
        : null;
    return (
      <div className="pb-20 min-h-screen">
        <PageHead
          title={`${selectedBook.name} ${selectedChapter} — Versículos | A Bíblia do Atalaia`}
          description={`Escolha o versículo de ${selectedBook.name} capítulo ${selectedChapter} e abra a leitura já nele, ou leia o capítulo inteiro.`}
          path={`/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}`}
          breadcrumbs={[
            { name: "Início", path: "/" },
            { name: "Bíblia", path: "/biblia" },
            { name: `${selectedBook.name} ${selectedChapter}`, path: `/biblia?book=${selectedBook.apiAbbrev}&chapter=${selectedChapter}` },
          ]}
        />
        <header className="px-5 pt-12 pb-4 flex items-center gap-3 max-w-4xl mx-auto">
          <button
            onClick={back}
            className="w-9 h-9 rounded-full bg-dark-card border border-white/10 flex items-center justify-center shrink-0"
            aria-label="Voltar para os capítulos"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex flex-col flex-1 min-w-0">
            <h1 className="text-lg font-bold truncate">
              {selectedBook.name} {selectedChapter}
            </h1>
            <span className="text-xs text-dark-muted">
              Escolha o versículo{verses.length > 0 ? ` · ${verses.length} versículos` : ""}
            </span>
          </div>
          <button
            onClick={() => setShowVersionPicker(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-dark-card border border-white/10 text-xs font-semibold shrink-0"
          >
            {getVersionById(bibleVersion).shortName}
            <ChevronDown className="w-3 h-3 text-dark-muted" />
          </button>
        </header>
        <div className="px-5 max-w-4xl mx-auto">
          {loading && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          )}
          {error && !loading && (
            <div className="text-center py-16">
              <p className="text-sm text-destructive mb-4">{error}</p>
              <button
                onClick={() => setChapterRequestKey((value) => value + 1)}
                className="text-primary text-sm font-semibold"
              >
                Tentar novamente
              </button>
            </div>
          )}
          {!loading && !error && verses.length > 0 && (
            <>
              {/* Grade só com os números, no mesmo desenho da grade de
                  capítulos (pedido do Rômulo, 15/12/2026): sem o conteúdo
                  do versículo antes de selecionar. */}
              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {verses.map((verse) => {
                  const isLastRead = lastReadVerse === verse.number;
                  return (
                    <button
                      key={verse.number}
                      onClick={() =>
                        go(
                          readingStep(selectedBook.apiAbbrev, selectedChapter, verse.number),
                          { __stepSeeded: true },
                        )
                      }
                      aria-label={
                        isLastRead
                          ? `Versículo ${verse.number} — último versículo lido`
                          : `Versículo ${verse.number}`
                      }
                      className={`relative aspect-square rounded-xl flex items-center justify-center text-sm font-semibold active:bg-primary active:text-primary-foreground transition-colors ${
                        isLastRead
                          ? "bg-amber-400/15 text-amber-700 dark:text-amber-300 ring-2 ring-amber-400"
                          : "bg-dark-card"
                      }`}
                    >
                      {verse.number}
                      {isLastRead && (
                        <span className="absolute bottom-1.5 w-1.5 h-1.5 rounded-full bg-amber-400" />
                      )}
                    </button>
                  );
                })}
              </div>
              {lastReadVerse !== null && (
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-300 mt-3">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  Último versículo lido: {lastReadVerse}
                </p>
              )}
            </>
          )}
        </div>
        {versionPickerModal}
      </div>
    );
  }

  // ── Capítulos do livro ──
  if (selectedBook) {
    return (
      <div className="pb-20 min-h-screen">
        <header className="px-5 pt-12 pb-4 flex items-center gap-3 max-w-4xl mx-auto">
          <button
            onClick={back}
            className="w-9 h-9 rounded-full bg-dark-card border border-white/10 flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold">{selectedBook.name}</h1>
          <span className="text-xs text-dark-muted">
            {selectedBook.chapters} capítulos
          </span>
        </header>
        <div className="px-5 grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2 max-w-4xl mx-auto">
          {Array.from({ length: selectedBook.chapters }, (_, index) => (
            <button
              key={index + 1}
              onClick={() => {
                // Livro -> capítulo -> versículo: tocar no capítulo
                // abre a lista de versículos dele.
                go(versesStep(selectedBook.apiAbbrev, index + 1), { __stepSeeded: true });
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="aspect-square rounded-xl bg-dark-card flex items-center justify-center text-sm font-semibold active:bg-primary active:text-primary-foreground transition-colors"
            >
              {index + 1}
            </button>
          ))}
        </div>
        {versionPickerModal}
      </div>
    );
  }

  // ── Book list ──
  return (
    <div className="pb-20 min-h-screen max-w-4xl mx-auto">
      <PageHead
        title="Bíblia Online — Todos os Livros | A Bíblia do Atalaia"
        description="Escolha o livro e capítulo. 66 livros da Bíblia disponíveis nas versões ARC, ACF, NVI e mais, com leitura offline."
        path="/biblia"
        breadcrumbs={[
          { name: "Início", path: "/" },
          { name: "Bíblia", path: "/biblia" },
        ]}
      />
      <header className="px-5 pt-12 pb-4 max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold">Bíblia</h1>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowVersionPicker(true)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-dark-card text-xs font-semibold"
            >
              {getVersionById(bibleVersion).shortName}
              <ChevronDown className="w-3 h-3 text-dark-muted" />
            </button>
          </div>
        </div>
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-dark-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar livro, versículo ou referência..."
            className="w-full bg-dark-card rounded-xl pl-10 pr-4 py-3 text-sm placeholder:text-dark-muted focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-dark-muted"
              aria-label="Limpar busca"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {!isSearching && (
        <div className="flex gap-2">
          {(["VT", "NT"] as const).map((currentTestament) => (
            <button
              key={currentTestament}
              onClick={() => setTestament(currentTestament)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                testament === currentTestament
                  ? "bg-primary text-primary-foreground"
                  : "bg-dark-card text-dark-muted"
              }`}
            >
              {currentTestament === "VT" ? "Velho Testamento" : "Novo Testamento"}
            </button>
          ))}
        </div>
        )}
      </header>
      {isSearching ? (
        <div className="px-5 space-y-6 max-w-3xl mx-auto">
          {parsedReference && (
            <section>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-dark-muted mb-2">Ir para</h2>
              <button
                onClick={() =>
                  openReference(parsedReference.book.apiAbbrev, parsedReference.chapter, parsedReference.verse)
                }
                className="w-full flex items-center justify-between p-4 rounded-xl bg-primary/10 border border-primary/30 active:bg-primary/20 transition-colors text-left"
              >
                <div className="flex items-center gap-3">
                  <BookOpen className="w-5 h-5 text-primary" />
                  <div>
                    <p className="font-semibold text-sm">
                      {parsedReference.book.name} {parsedReference.chapter}
                      {parsedReference.verse ? `:${parsedReference.verse}` : ""}
                    </p>
                    <p className="text-xs text-dark-muted">Abrir referência</p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-primary" />
              </button>
            </section>
          )}

          {booksMatchingSearch.length > 0 && (
            <section>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-dark-muted mb-2">Livros</h2>
              <div className="space-y-1">
                {booksMatchingSearch.slice(0, 8).map((book) => (
                  <button
                    key={book.abbrev}
                    onClick={() => {
                      go(chaptersStep(book.apiAbbrev), { __stepSeeded: true });
                    }}
                    className="w-full flex items-center justify-between py-3 px-4 rounded-xl active:bg-dark-card transition-colors text-left"
                  >
                    <div>
                      <p className="font-semibold text-sm">{book.name}</p>
                      <p className="text-xs text-dark-muted">
                        {book.chapters} capítulo{book.chapters > 1 ? "s" : ""}
                      </p>
                    </div>
                    <span className="text-xs text-dark-muted">{book.abbrev}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-dark-muted mb-2 flex items-center gap-2">
              Versículos ({getVersionById(bibleVersion).shortName})
              {verseHitsLoading && <Loader2 className="w-3 h-3 animate-spin" />}
            </h2>
            {trimmedSearch.length < 3 ? (
              <p className="text-xs text-dark-muted">Digite pelo menos 3 letras para buscar em versículos.</p>
            ) : verseHits.length === 0 && !verseHitsLoading ? (
              <p className="text-xs text-dark-muted">Nenhum versículo encontrado nesta versão.</p>
            ) : (
              <div className="space-y-2">
                {verseHits.slice(0, 20).map((hit) => (
                  <button
                    key={`${hit.bookAbbrev}-${hit.chapter}-${hit.verse}`}
                    onClick={() => openReference(hit.bookAbbrev, hit.chapter, hit.verse)}
                    className="w-full text-left p-3 rounded-xl bg-dark-card active:bg-dark-card-hover transition-colors"
                  >
                    <p className="text-xs font-semibold text-primary mb-1">{hit.reference}</p>
                    <p className="text-sm leading-relaxed line-clamp-3">{hit.text}</p>
                  </button>
                ))}
                {verseHits.length > 20 && (
                  <p className="text-xs text-dark-muted text-center pt-1">
                    Mostrando 20 de {verseHits.length} resultados
                  </p>
                )}
                {trimmedSearch.length >= 3 && (
                  <button
                    onClick={handleSearchOtherVersions}
                    disabled={searchingOtherVersions}
                    className="w-full mt-2 py-2.5 rounded-xl bg-dark-card text-xs font-semibold text-dark-muted active:bg-dark-card-hover transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {searchingOtherVersions ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" /> Buscando em outras versões...
                      </>
                    ) : otherVersionHits.length > 0 ? (
                      "Atualizar busca em outras versões"
                    ) : (
                      "Buscar em outras versões"
                    )}
                  </button>
                )}
              </div>
            )}
          </section>

          {otherVersionHits.map(({ versionId, results }) => (
            <section key={versionId}>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-dark-muted mb-2">
                Versículos ({getVersionById(versionId).shortName})
              </h2>
              <div className="space-y-2">
                {results.slice(0, 10).map((hit) => (
                  <button
                    key={`${versionId}-${hit.bookAbbrev}-${hit.chapter}-${hit.verse}`}
                    onClick={() => openReference(hit.bookAbbrev, hit.chapter, hit.verse)}
                    className="w-full text-left p-3 rounded-xl bg-dark-card active:bg-dark-card-hover transition-colors"
                  >
                    <p className="text-xs font-semibold text-primary mb-1">{hit.reference}</p>
                    <p className="text-sm leading-relaxed line-clamp-3">{hit.text}</p>
                  </button>
                ))}
                {results.length > 10 && (
                  <p className="text-xs text-dark-muted text-center">+{results.length - 10} outros</p>
                )}
              </div>
            </section>
          ))}

          <section>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-dark-muted mb-2">Busca inteligente</h2>
            <button
              onClick={handleSmartSearch}
              disabled={smartLoading}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-primary/20 to-primary/10 border border-primary/30 text-sm font-semibold text-primary active:opacity-80 transition disabled:opacity-60"
            >
              {smartLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Pensando...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" /> {smartResults ? "Buscar novamente com IA" : "Buscar com IA"}
                </>
              )}
            </button>
            {smartError && <p className="text-xs text-destructive mt-2">{smartError}</p>}
            {smartResults && smartResults.length === 0 && !smartLoading && (
              <p className="text-xs text-dark-muted mt-2">A IA não encontrou versículos relacionados.</p>
            )}
            {smartResults && smartResults.length > 0 && (
              <div className="space-y-2 mt-3">
                {smartResults.map((r, idx) => {
                  return (
                    <button
                      key={`${r.ref}-${idx}`}
                      onClick={() => openReference(r.bookAbbrev, r.chapter, r.verse)}
                      className="w-full text-left p-3 rounded-xl bg-dark-card active:bg-dark-card-hover transition-colors disabled:opacity-70"
                    >
                      <p className="text-xs font-semibold text-primary mb-1">{r.ref}</p>
                      <p className="text-sm leading-relaxed mb-1.5">{r.text}</p>
                      {r.explanation && (
                        <p className="text-xs text-dark-muted italic">{r.explanation}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
      <div className="px-5 space-y-1 grid grid-cols-1 md:grid-cols-2 gap-x-6">
        {filteredBooks.map((book) => (
          <button
            key={book.abbrev}
            onClick={() => {
              go(chaptersStep(book.apiAbbrev), { __stepSeeded: true });
            }}
            className="w-full flex items-center justify-between py-3.5 px-4 rounded-xl active:bg-dark-card transition-colors text-left"
          >
            <div>
              <p className="font-semibold text-sm">{book.name}</p>
              <p className="text-xs text-dark-muted">
                {book.chapters} capítulo{book.chapters > 1 ? "s" : ""}
              </p>
            </div>
            <span className="text-xs text-dark-muted">{book.abbrev}</span>
          </button>
        ))}
      </div>
      )}
      {versionPickerModal}
      <ShareMenu text={shareMenuText} open={showShareMenu} onClose={() => setShowShareMenu(false)} />
    </div>
  );
};

// ── Verse Row Component ──
interface VerseRowProps {
  verse: BibleVerse;
  isHighlighted: boolean;
  isSelected: boolean;
  highlightColor?: string;
  isRedLetter?: boolean;
  isSaved: boolean;
  fontSize?: number;
  onTap: (verseNumber: number) => void;
  onSave: (v: BibleVerse) => void;
  onShare: (v: BibleVerse) => void;
  onImage: (v: BibleVerse) => void;
}

const VerseRow = ({ verse, isHighlighted, isSelected, highlightColor, isRedLetter, isSaved, fontSize = 16, onTap, onSave, onShare, onImage }: VerseRowProps) => {
  return (
    <div
      id={`verse-${verse.number}`}
      className={`group scroll-mt-24 rounded-lg transition-all py-2.5 px-3 cursor-pointer active:scale-[0.99] ${
        isHighlighted ? "bg-primary/10" : ""
      } ${isSelected ? "verse-selected" : ""}`}
      style={
        highlightColor && !isSelected
          ? {
              background: `linear-gradient(90deg, ${highlightColor}38 0%, ${highlightColor}14 100%)`,
              borderLeft: `4px solid ${highlightColor}`,
              boxShadow: `inset 0 0 0 1px ${highlightColor}22`,
            }
          : undefined
      }
      onClick={() => onTap(verse.number)}
    >
      <p className={`font-scripture leading-[1.85] ${isRedLetter ? "text-red-400" : ""}`} style={{ fontSize: `${fontSize}px` }}>
        <span
          className="font-bold mr-2 text-xs align-super text-amber-700 dark:text-amber-400"
          style={
            highlightColor
              ? { color: highlightColor, textShadow: `0 0 8px ${highlightColor}66` }
              : isRedLetter
                ? { color: "#ef4444" }
                : undefined
          }
        >
          {verse.number}
        </span>
        {verse.text}
      </p>
      {!isSelected && (
        <div className="flex items-center gap-3 mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <button onClick={(e) => { e.stopPropagation(); onSave(verse); }} className="p-1">
            <BookmarkPlus
              className={`w-4 h-4 ${isSaved ? "fill-primary text-primary" : "text-dark-muted"}`}
            />
          </button>
          <button onClick={(e) => { e.stopPropagation(); onShare(verse); }} className="p-1">
            <Share2 className="w-4 h-4 text-dark-muted" />
          </button>
          <button onClick={(e) => { e.stopPropagation(); onImage(verse); }} className="p-1">
            <ImageIcon className="w-4 h-4 text-dark-muted" />
          </button>
        </div>
      )}
      
    </div>
  );
};

export default BiblePage;
