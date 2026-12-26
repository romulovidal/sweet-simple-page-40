import { useState, useCallback } from "react";
import { Link2, Loader2, X, BrainCircuit, Share2, Copy } from "lucide-react";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import { aiSanitizeSchema } from "../../lib/markdownSanitize";
import { aiMarkdownComponents, normalizeAiMarkdown } from "../../lib/aiMarkdown";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAIStream } from "@/hooks/useAIStream";
import ShareMenu from "@/components/ShareMenu";
import { useBackHandler } from "@/hooks/useBackHandler";
import VersePreviewModal, {
  type VersePreviewTarget,
} from "@/components/VersePreviewModal";
import { TARGUM_BOOK_LIST } from "@/lib/targumStudy";

// Referências citadas pela IA viram clicáveis: abrir o versículo
// conectado num modal, sem perder o lugar (pedido do Rômulo, 26/12).
const REF_ALIASES: Record<string, string> = {
  Salmo: "sl",
  Cantares: "ct",
  "Cântico dos Cânticos": "ct",
  Eclesiastes: "ec",
  Apocalipse: "ap",
};
const REF_NAMES: [string, string][] = [
  ...TARGUM_BOOK_LIST.map(([abbrev, name]) => [name, abbrev] as [string, string]),
  ...Object.entries(REF_ALIASES).map(([name, abbrev]) => [name, abbrev] as [string, string]),
].sort((a, b) => b[0].length - a[0].length);

// A IA escreve de vários jeitos: "1Coríntios 1:1" (número colado, print
// do Rômulo 26/12), "1 Pedro", "II Reis", "1ª João", sem acento
// ("Genesis", "Joao"), abreviado ("1Co", "Sl.") e com intervalo
// ("Gênesis 1:6-7"). O reconhecedor aceita todas essas variantes.
const ACCENT_CLASS: Record<string, string> = {
  a: "[aáàâã]", á: "[aáàâã]", à: "[aáàâã]", â: "[aáàâã]", ã: "[aáàâã]",
  e: "[eéèê]", é: "[eéèê]", è: "[eéèê]", ê: "[eéèê]",
  i: "[iíìî]", í: "[iíìî]", ì: "[iíìî]", î: "[iíìî]",
  o: "[oóòôõ]", ó: "[oóòôõ]", ò: "[oóòôõ]", ô: "[oóòôõ]", õ: "[oóòôõ]",
  u: "[uúùû]", ú: "[uúùû]", ù: "[uúùû]", û: "[uúùû]",
  c: "[cç]", ç: "[cç]",
};
const ORDINAL_VARIANTS: Record<string, string> = {
  "1": "(?:1ª?|I)",
  "2": "(?:2ª?|II)",
  "3": "(?:3ª?|III)",
};

function namePattern(name: string): string {
  return [...name]
    .map((ch) => {
      if (ch === " ") return "\\s*";
      if (ORDINAL_VARIANTS[ch]) return ORDINAL_VARIANTS[ch];
      const lower = ch.toLowerCase();
      if (ACCENT_CLASS[lower]) return ACCENT_CLASS[lower];
      return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
}

function normalizeRefName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ª/g, "")
    .replace(/\s+/g, "")
    .replace(/\.$/, "")
    .replace(/^(iii|ii|i)(?=[a-z])/, (m) => ({ i: "1", ii: "2", iii: "3" })[m] ?? m);
}

// Dois níveis: com acento primeiro ("Jó" ≠ abreviatura "Jo" de João),
// sem acento como reserva ("Genesis", "Corintios").
function exactRefKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ª/g, "")
    .replace(/\s+/g, "")
    .replace(/\.$/, "")
    .replace(/^(iii|ii|i)(?=[a-záàâãéèêíìîóòôõúùûç])/, (m) =>
      ({ i: "1", ii: "2", iii: "3" })[m] ?? m,
    );
}
const REF_LOOKUP_EXACT = new Map<string, string>();
const REF_LOOKUP_PLAIN = new Map<string, string>();
for (const [name, abbrev] of REF_NAMES) {
  REF_LOOKUP_EXACT.set(exactRefKey(name), abbrev);
  REF_LOOKUP_PLAIN.set(normalizeRefName(name), abbrev);
}
for (const [abbrev] of TARGUM_BOOK_LIST) {
  REF_LOOKUP_EXACT.set(exactRefKey(abbrev), abbrev);
  if (!REF_LOOKUP_PLAIN.has(normalizeRefName(abbrev)))
    REF_LOOKUP_PLAIN.set(normalizeRefName(abbrev), abbrev);
}

const REF_ALTERNATIVES = [
  ...REF_NAMES.map(([n]) => namePattern(n)),
  // Abreviaturas: "1Co", "Sl", "Gn." — exigem capítulo:versículo depois.
  ...TARGUM_BOOK_LIST.map(([abbrev]) => `${namePattern(abbrev)}\\.?`),
].sort((a, b) => b.length - a.length);

const REF_PATTERN = new RegExp(
  `(?<![\\p{L}\\d])(${REF_ALTERNATIVES.join("|")})\\s*(\\d{1,3})\\s*(?::|\\.|,)\\s*(\\d{1,3})` +
    `(?:\\s*[-–—]\\s*(?:\\d{1,3}\\s*:\\s*)?\\d{1,3})?` +
    `(?:\\s*,\\s*\\d{1,3}(?!\\d))*`,
  "giu",
);

function linkifyReferences(markdown: string): string {
  return markdown.replace(REF_PATTERN, (whole, name: string, ch: string, v: string) => {
    const abbrev =
      REF_LOOKUP_EXACT.get(exactRefKey(name)) ??
      REF_LOOKUP_PLAIN.get(normalizeRefName(name));
    if (!abbrev) return whole;
    return `[${whole}](#verseref/${abbrev}/${ch}/${v})`;
  });
}

interface Props {
  reference: string;
  text: string;
  enabled: boolean;
  label?: string;
  /** No Targum o modal mostra as três camadas; fora, a versão em uso. */
  targumMode?: boolean;
  versionId?: string;
  versionLabel?: string;
  onOpenChapter?: (abbrev: string, chapter: number, verse: number) => void;
}

const AIConnections = ({
  reference,
  text,
  enabled,
  label,
  targumMode,
  versionId,
  versionLabel,
  onOpenChapter,
}: Props) => {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<VersePreviewTarget | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const { content, loading, run, reset } = useAIStream();
  useBackHandler(open, () => setOpen(false));

  const handleOpen = useCallback(() => {
    if (!text.trim()) {
      toast.error("Aguarde a tradução fiel terminar para usar esta ferramenta no Modo Targum.");
      return;
    }
    setOpen(true);
    reset();
    run("connections", reference, text);
  }, [reference, text, run, reset]);

  if (!enabled) return null;

  const shareText = `🔗 Conexões Bíblicas — ${reference}\n\n${content}\n\n— Bíblia do Atalaia\nhttps://biblia.atalaias.online`;

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `Conexões Bíblicas — ${reference}`, text: shareText });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    setShareOpen(true);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success("Copiado!");
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  return (
    <>
      <div className="flex flex-col items-center gap-1 shrink-0">
        <button
          onClick={handleOpen}
          data-tour="bible-action-connections"
          className="h-11 w-11 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-95 transition-all flex items-center justify-center"
          title="Conexões Bíblicas"
        >
          <Link2 className="w-[18px] h-[18px] text-emerald-400" />
        </button>
        {label && <span className="hidden lg:inline text-[10px] font-medium text-dark-text">{label}</span>}
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] rounded-t-[2rem] p-0 flex flex-col border-0 [&>button.absolute]:hidden"
          style={{ background: "linear-gradient(180deg, hsl(var(--dark-bg)) 0%, hsl(var(--dark-card)) 100%)" }}
        >
          <SheetHeader className="relative px-5 pt-5 pb-4 flex-shrink-0">
            <div className="absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1 rounded-full bg-[hsl(var(--dark-muted)/0.3)]" />
            <div className="flex items-center justify-between mt-2">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-[0_2px_12px_rgba(16,185,129,0.3)]">
                  <Link2 className="w-[18px] h-[18px] text-white" />
                </div>
                <div>
                  <SheetTitle className="text-base font-bold text-[hsl(var(--dark-text))]">Conexões Bíblicas</SheetTitle>
                  <p className="text-[10px] text-[hsl(var(--dark-muted))] font-medium uppercase tracking-widest">Referências Cruzadas</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {content && !loading && (
                  <>
                    <button
                      onClick={handleCopy}
                      className="hidden lg:inline-flex p-2 rounded-xl bg-[hsl(var(--dark-card))] hover:bg-[hsl(var(--dark-card)/0.8)] transition-colors"
                      title="Copiar"
                    >
                      <Copy className="w-4 h-4 text-[hsl(var(--dark-muted))]" />
                    </button>
                    <button
                      onClick={handleShare}
                      className="p-2 rounded-xl bg-[hsl(var(--dark-card))] hover:bg-[hsl(var(--dark-card)/0.8)] transition-colors"
                      title="Compartilhar"
                    >
                      <Share2 className="w-4 h-4 text-[hsl(var(--dark-muted))]" />
                    </button>
                  </>
                )}
                <button onClick={() => setOpen(false)} className="p-2 rounded-xl bg-[hsl(var(--dark-card))]">
                  <X className="w-4 h-4 text-[hsl(var(--dark-muted))]" />
                </button>
              </div>
            </div>
            <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <span className="text-xs font-semibold text-emerald-400">{reference}</span>
            </div>
            <div className="absolute bottom-0 left-5 right-5 h-px bg-gradient-to-r from-transparent via-[hsl(var(--dark-muted)/0.2)] to-transparent" />
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-none px-5 py-5">
            {loading && !content && (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <BrainCircuit className="w-8 h-8 text-emerald-500 animate-pulse" />
                <p className="text-sm text-[hsl(var(--dark-muted))]">Buscando conexões...</p>
              </div>
            )}
            {content && (
              <div className="prose prose-sm prose-invert max-w-none text-[hsl(var(--dark-text))] prose-headings:text-emerald-700 dark:prose-headings:text-emerald-400 prose-strong:text-emerald-700 dark:prose-strong:text-emerald-300 prose-p:text-sm prose-p:leading-[1.8] prose-p:my-4 prose-li:marker:text-emerald-500 prose-h2:border-b prose-h2:border-emerald-500/20 prose-h2:pb-2 prose-table:w-full prose-table:min-w-[540px] prose-table:border prose-table:border-black/10 dark:prose-table:border-white/15 prose-tr:even:bg-black/[0.03] dark:prose-tr:even:bg-white/[0.02] prose-table:text-[13px] prose-th:bg-emerald-500/10 prose-th:text-emerald-700 dark:prose-th:text-emerald-300 prose-th:px-3 prose-th:py-3 prose-th:border prose-th:border-black/10 dark:prose-th:border-white/15 prose-td:px-3 prose-td:py-3 prose-td:border prose-td:border-black/10 dark:prose-td:border-white/15 prose-hr:my-8 prose-hr:border-black/10 dark:prose-hr:border-white/10 prose-ul:my-4 prose-ol:my-4 prose-li:my-2 prose-table:my-6 prose-mark:bg-emerald-400/25 prose-mark:text-emerald-900 dark:prose-mark:text-emerald-100 prose-mark:px-1 prose-mark:rounded">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkBreaks]}
                  rehypePlugins={[rehypeRaw, [rehypeSanitize, aiSanitizeSchema]]}
                  components={{
                    ...aiMarkdownComponents,
                    a: ({ href, children }) => {
                      const m = href?.match(/^#verseref\/([a-z0-9]+)\/(\d+)\/(\d+)$/);
                      if (!m) {
                        return (
                          <a href={href} target="_blank" rel="noreferrer">
                            {children}
                          </a>
                        );
                      }
                      const name =
                        TARGUM_BOOK_LIST.find(([a]) => a === m[1])?.[1] ?? m[1];
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setPreview({
                              kind: "verse",
                              abbrev: m[1],
                              name,
                              chapter: Number(m[2]),
                              verse: Number(m[3]),
                            })
                          }
                          className="font-bold text-emerald-700 dark:text-emerald-300 underline decoration-dotted underline-offset-2 active:scale-95"
                        >
                          {children}
                        </button>
                      );
                    },
                  }}
                >
                  {linkifyReferences(normalizeAiMarkdown(content))}
                </ReactMarkdown>
              </div>
            )}
            {loading && content && (
              <div className="flex items-center gap-2 mt-4 px-3 py-2 rounded-xl bg-emerald-500/5 border border-emerald-500/10 w-fit">
                <Loader2 className="w-3 h-3 animate-spin text-emerald-500" />
                <span className="text-xs text-emerald-400">Escrevendo...</span>
              </div>
            )}
          </div>
          {!loading && content && (
            <div className="px-5 py-3 border-t border-[hsl(var(--dark-muted)/0.1)] flex-shrink-0">
              <p className="text-[10px] text-center text-[hsl(var(--dark-muted)/0.5)]">
                ✨ Conexões Bíblicas • Bíblia do Atalaia
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <ShareMenu text={shareText} open={shareOpen} onClose={() => setShareOpen(false)} />

      <VersePreviewModal
        target={preview}
        display={targumMode ? "targum" : "version"}
        versionId={versionId}
        versionLabel={versionLabel}
        onClose={() => setPreview(null)}
        onOpenChapter={(abbrev, ch, v) => {
          setOpen(false);
          onOpenChapter?.(abbrev, ch, v);
        }}
      />
    </>
  );
};

export default AIConnections;
