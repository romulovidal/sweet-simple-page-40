import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, BookOpen, Loader2, X } from "lucide-react";
import { getChapter } from "@/services/bibleApi";
import { supabase } from "@/integrations/supabase/client";
import {
  loadTargumChapter,
  targumTransliteration,
  type TargumChapterData,
  type TargumVerse,
} from "@/lib/targum";
import { useBackHandler } from "@/hooks/useBackHandler";
import { loadOccRefs, TARGUM_BOOK_LIST } from "@/lib/targumStudy";

/**
 * Modal de versículo conectado (pedido do Rômulo, 26/12/2026): clicar
 * numa referência — na concordância "onde mais aparece" do Targum ou
 * numa conexão bíblica — abre o texto específico daquele versículo sem
 * perder o lugar. No Targum mostra as três camadas (original,
 * transliteração, tradução fiel ou KJA de apoio rotulada); fora dele,
 * o texto na versão em uso, com opção de ver no Targum ali mesmo.
 */

export interface VersePreviewRef {
  abbrev: string;
  name: string;
  chapter: number;
  verse: number;
}

export type VersePreviewTarget =
  | ({ kind: "verse"; strong?: string } & VersePreviewRef)
  | {
      kind: "list";
      /** Ex.: "רָעָה (Ro'eh) — onde mais aparece". */
      title: string;
      refs: VersePreviewRef[];
      total: number;
      strong?: string;
    };

interface Props {
  target: VersePreviewTarget | null;
  /** "targum": três camadas. "version": texto na versão em uso. */
  display: "targum" | "version";
  versionId?: string;
  versionLabel?: string;
  onClose: () => void;
  /** Ir ao capítulo (navegação normal do app, mantendo o modo atual). */
  onOpenChapter?: (abbrev: string, chapter: number, verse: number) => void;
}

type VerseState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      kind: "targum";
      book: TargumChapterData;
      verse: TargumVerse;
      translation: string | null;
      fallback: boolean;
      translating: boolean;
    }
  | { kind: "version"; text: string };

const VersePreviewModal = ({
  target,
  display,
  versionId,
  versionLabel,
  onClose,
  onOpenChapter,
}: Props) => {
  const [current, setCurrent] = useState<VersePreviewRef | null>(null);
  const [showTargum, setShowTargum] = useState(display === "targum");
  const [state, setState] = useState<VerseState>({ kind: "loading" });
  // Ocorrências absurdas ('et = 10.946) entram paginadas: a grade
  // mostra um lote por vez e "mostrar mais" acrescenta sem travar.
  const [visibleRefs, setVisibleRefs] = useState(120);
  // Concordância completa (todas as ocorrências alcançáveis): o léxico
  // traz só as 48 primeiras refs; ao abrir a lista, busca o restante
  // sob demanda em /targum/occ/. null = ainda não chegou/sem arquivo
  // (palavra pouco frequente: as refs do léxico já são todas).
  const [fullRefs, setFullRefs] = useState<VersePreviewRef[] | null>(null);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [refsError, setRefsError] = useState(false);
  const [refsRetryKey, setRefsRetryKey] = useState(0);
  const runRef = useRef(0);

  // Novo alvo: versículo abre direto; lista abre na lista de ocorrências.
  useEffect(() => {
    setShowTargum(display === "targum");
    setCurrent(target?.kind === "verse" ? target : null);
    setVisibleRefs(120);
    setFullRefs(null);
    setRefsError(false);
    if (target?.kind === "list" && target.strong) {
      let alive = true;
      setLoadingRefs(true);
      loadOccRefs(target.strong)
        .then((refs) => {
          if (!alive) return;
          if (!refs) {
            // Léxico truncado em 48 sem arquivo completo = lista
            // incompleta: erro honesto, nunca 48 como se fossem todas.
            if (target.refs.length >= 48) setRefsError(true);
            return;
          }
          setFullRefs(
            refs.map((r) => {
              const [abbrev, name] = TARGUM_BOOK_LIST[r[0]] || ["", ""];
              return { abbrev, name, chapter: r[1], verse: r[2] };
            }),
          );
        })
        .catch((err) => {
          console.error("[targum] concordância completa:", err);
          if (alive) setRefsError(true);
        })
        .finally(() => {
          if (alive) setLoadingRefs(false);
        });
      return () => {
        alive = false;
      };
    }
    setLoadingRefs(false);
  }, [target, display, refsRetryKey]);

  useBackHandler(
    !!target,
    () => {
      if (target?.kind === "list" && current) setCurrent(null);
      else onClose();
    },
    // Verse target: key estável desde a abertura (current ainda é null
    // no 1º render) — rearmar aqui disparava history.back() de limpeza
    // contra o modal recém-aberto. Só a lista rearma list→verse.
    target?.kind === "list" ? (current ? "verse" : "list") : "verse",
  );

  // Trava a rolagem do fundo enquanto o modal está aberto; a rolagem
  // válida é a interna da folha (gesto não vaza pra página/menu).
  useEffect(() => {
    if (!target) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [target]);

  const load = useCallback(async () => {
    if (!current) return;
    const run = ++runRef.current;
    setState({ kind: "loading" });
    const { abbrev, chapter, verse } = current;
    try {
      if (!showTargum) {
        const data = await getChapter(abbrev, chapter, versionId || "nvi");
        if (runRef.current !== run) return;
        const found = data.verses.find((v) => v.number === verse);
        if (!found) throw new Error("Versículo não encontrado nesta versão.");
        setState({ kind: "version", text: found.text });
        return;
      }
      const book = await loadTargumChapter(abbrev, chapter);
      if (runRef.current !== run) return;
      const found = book.verses.find((v) => v.v === verse);
      if (!found) {
        throw new Error(
          "Este versículo não está no texto original usado no Modo Targum.",
        );
      }
      // Original + transliteração já aparecem; a tradução fiel vem da
      // edge (cache permanente) e, se falhar, entra a KJA rotulada.
      setState({
        kind: "targum",
        book,
        verse: found,
        translation: null,
        fallback: false,
        translating: true,
      });
      let translation: string | null = null;
      try {
        const { data, error } = await supabase.functions.invoke(
          "targum-chapter",
          { body: { book: abbrev, chapter, verses: [verse] } },
        );
        if (error) throw error;
        const rows = (data as { verses?: { v: number; translation: string }[] })
          ?.verses;
        translation =
          rows?.find((r) => r.v === verse)?.translation ?? rows?.[0]?.translation ?? null;
      } catch (err) {
        console.error("[targum] modal tradução:", err);
      }
      if (runRef.current !== run) return;
      if (translation) {
        setState({
          kind: "targum",
          book,
          verse: found,
          translation,
          fallback: false,
          translating: false,
        });
        return;
      }
      let fallbackText: string | null = null;
      try {
        const kja = await getChapter(abbrev, chapter, "kja");
        fallbackText =
          kja.verses.find((v) => v.number === verse)?.text ?? null;
      } catch (err) {
        console.error("[targum] modal fallback KJA:", err);
      }
      if (runRef.current !== run) return;
      setState({
        kind: "targum",
        book,
        verse: found,
        translation: fallbackText,
        fallback: !!fallbackText,
        translating: false,
      });
    } catch (err) {
      if (runRef.current !== run) return;
      setState({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Não foi possível abrir este versículo agora.",
      });
    }
  }, [current, showTargum, versionId]);

  useEffect(() => {
    if (current) void load();
    return () => {
      runRef.current++;
    };
  }, [current, load]);

  if (!target) return null;

  const isList = target.kind === "list" && !current;
  const strong = target.strong;
  const title = current
    ? `${current.name} ${current.chapter}:${current.verse}`
    : target.kind === "list"
      ? target.title
      : "";

  // Portal no body: dentro da página, um ancestral com transform/
  // animação cria stacking context e o menu inferior (z-50) e o botão
  // flutuante ficavam SOBRE o modal mesmo com z alto aqui dentro.
  return createPortal(
    <div
      className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px]"
      style={{
        zIndex: 9999,
        height: "100dvh",
        touchAction: "pan-y",
        // A folha das Conexões é um diálogo modal (Radix): ela põe
        // pointer-events:none no body e só o conteúdo dela recebe
        // toque. Este modal vive num portal fora dela, então herdava
        // o none — aparecia por cima, mas o X não respondia.
        pointerEvents: "auto",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-t-[2rem] sm:rounded-[2rem] border border-amber-600/40 shadow-2xl animate-fade-up"
        style={{
          maxHeight: "calc(100dvh - env(safe-area-inset-top, 0px) - 12px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          background:
            "linear-gradient(180deg, hsl(var(--dark-bg)) 0%, hsl(var(--dark-card)) 100%)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
          <div className="flex items-center gap-2 min-w-0">
            {target.kind === "list" && current && (
              <button
                onClick={() => setCurrent(null)}
                className="p-2 rounded-xl bg-amber-500/15 active:scale-95"
                aria-label="Voltar às ocorrências"
              >
                <ArrowLeft className="w-4 h-4 text-amber-700 dark:text-amber-300" />
              </button>
            )}
            <div className="min-w-0">
              <p className="font-scripture text-lg font-bold leading-tight text-dark-text truncate">
                {title}
              </p>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-700 dark:text-amber-300">
                {isList
                  ? loadingRefs
                    ? `${target.total} ocorrências — carregando todas as referências…`
                    : refsError
                      ? `${target.total} ocorrências — lista incompleta agora`
                      : `${target.total} ocorrências em ${
                          (fullRefs ?? target.refs).length
                        } versículos — toque numa referência`
                  : showTargum
                    ? "א Modo Targum"
                    : versionLabel || "Versão em uso"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-3 -m-1 rounded-xl bg-[hsl(var(--dark-card))] active:scale-95 shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4 text-dark-muted" />
          </button>
        </div>

        <div
          className="px-5 pb-5"
          style={{
            flex: "1 1 auto",
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
            overscrollBehavior: "contain",
            touchAction: "pan-y",
            WebkitOverflowScrolling: "touch",
          }}
        >
        {isList && target.kind === "list" && (
          <div className="mt-4">
            <p className="flex flex-wrap gap-1.5">
              {(fullRefs ?? target.refs).slice(0, visibleRefs).map((r, i) => (
                <button
                  key={i}
                  onClick={() => setCurrent(r)}
                  className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[12px] font-semibold text-amber-800 dark:text-amber-200 active:scale-95"
                >
                  {r.name} {r.chapter}:{r.verse}
                </button>
              ))}
            </p>
            {visibleRefs < (fullRefs ?? target.refs).length && (
              <button
                onClick={() => setVisibleRefs((n) => n + 480)}
                className="mt-3 rounded-full bg-amber-500 px-4 py-2 text-[13px] font-bold text-black active:scale-95"
              >
                Mostrar mais (
                {(fullRefs ?? target.refs).length - visibleRefs} versículos
                restantes)
              </button>
            )}
            {refsError && !loadingRefs ? (
              <p className="mt-3 text-xs text-destructive">
                Não foi possível carregar todas as referências — acima estão
                só as primeiras {target.refs.length}.{" "}
                <button
                  onClick={() => setRefsRetryKey((k) => k + 1)}
                  className="font-bold underline"
                >
                  Tentar novamente
                </button>
              </p>
            ) : (
              <p className="mt-3 text-xs text-dark-muted">
                {loadingRefs
                  ? "Carregando todas as referências…"
                  : `Mostrando ${Math.min(
                      visibleRefs,
                      (fullRefs ?? target.refs).length,
                    )} de ${(fullRefs ?? target.refs).length} versículos (${
                      target.total
                    } ocorrências no total — uma palavra pode aparecer mais de uma vez no mesmo versículo).`}
              </p>
            )}
          </div>
        )}

        {current && state.kind === "loading" && (
          <div className="flex flex-col items-center justify-center py-14 gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
            <p className="text-sm text-dark-muted">Abrindo o versículo…</p>
          </div>
        )}

        {current && state.kind === "error" && (
          <div className="py-10 text-center">
            <p className="text-sm text-destructive">{state.message}</p>
            <button
              onClick={() => void load()}
              className="mt-3 text-sm font-bold text-amber-700 dark:text-amber-300 underline"
            >
              Tentar de novo
            </button>
          </div>
        )}

        {current && state.kind === "version" && (
          <p className="font-scripture mt-4 text-[18px] leading-relaxed text-dark-text">
            {state.text}
          </p>
        )}

        {current && state.kind === "targum" && (
          <div className="mt-3">
            <p
              dir={state.book.dir}
              lang={state.book.lang}
              className={`targum-original text-[26px] leading-[1.9] text-dark-text ${
                state.book.dir === "rtl" ? "text-right" : "text-left"
              }`}
            >
              {state.verse.w.map((w, wi) => (
                <span key={wi}>
                  <span
                    className={
                      strong && w[3] === strong
                        ? "rounded bg-amber-500/35 px-0.5 font-bold"
                        : undefined
                    }
                  >
                    {w[0]}
                  </span>
                  {w[0].endsWith("־") ? "" : " "}
                </span>
              ))}
            </p>
            <p className="mt-1 text-[15px] italic leading-relaxed text-dark-muted">
              {targumTransliteration(state.verse)}
            </p>
            {state.translating ? (
              <p className="mt-3 flex items-center gap-2 text-sm text-dark-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                Traduzindo do original…
              </p>
            ) : state.translation ? (
              <>
                {state.fallback && (
                  <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    KJA — tradução de apoio
                  </p>
                )}
                <p className="font-scripture mt-2 text-[17px] leading-relaxed text-dark-text">
                  {state.translation}
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-destructive">
                Não foi possível traduzir agora — nem a fiel nem a KJA de
                apoio vieram.{" "}
                <button
                  onClick={() => void load()}
                  className="font-bold underline"
                >
                  Tentar novamente
                </button>
              </p>
            )}
          </div>
        )}

        {current && state.kind !== "loading" && (
          <div className="mt-5 flex flex-wrap gap-2">
            {!showTargum && (
              <button
                onClick={() => setShowTargum(true)}
                className="rounded-full bg-amber-500 px-4 py-2 text-[13px] font-bold text-black active:scale-95"
              >
                א Ver no Modo Targum
              </button>
            )}
            {onOpenChapter && (
              <button
                onClick={() => {
                  onClose();
                  onOpenChapter(current.abbrev, current.chapter, current.verse);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-4 py-2 text-[13px] font-bold text-amber-800 dark:text-amber-200 active:scale-95"
              >
                <BookOpen className="w-4 h-4" />
                Ir ao capítulo
              </button>
            )}
          </div>
        )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default VersePreviewModal;