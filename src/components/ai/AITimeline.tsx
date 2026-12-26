import { useState, useCallback } from "react";
import { Clock, Loader2, X, BrainCircuit, Share2, Copy } from "lucide-react";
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

interface Props {
  reference: string;
  text: string;
  enabled: boolean;
  label?: string;
}

const AITimeline = ({ reference, text, enabled, label }: Props) => {
  const [open, setOpen] = useState(false);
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
    run("timeline", reference, text);
  }, [reference, text, run, reset]);

  if (!enabled) return null;

  const shareText = `⏳ Linha do Tempo — ${reference}\n\n${content}\n\n— Bíblia do Atalaia\nhttps://biblia.atalaias.online`;

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `Linha do Tempo — ${reference}`, text: shareText });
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
          data-tour="bible-action-timeline"
          className="h-11 w-11 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 active:scale-95 transition-all flex items-center justify-center"
          title="Linha do Tempo"
        >
          <Clock className="w-[18px] h-[18px] text-orange-400" />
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
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center shadow-[0_2px_12px_rgba(249,115,22,0.3)]">
                  <Clock className="w-[18px] h-[18px] text-white" />
                </div>
                <div>
                  <SheetTitle className="text-base font-bold text-[hsl(var(--dark-text))]">Linha do Tempo</SheetTitle>
                  <p className="text-[10px] text-[hsl(var(--dark-muted))] font-medium uppercase tracking-widest">Contexto Histórico</p>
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
            <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-500/10 border border-orange-500/20">
              <span className="text-xs font-semibold text-orange-400">{reference}</span>
            </div>
            <div className="absolute bottom-0 left-5 right-5 h-px bg-gradient-to-r from-transparent via-[hsl(var(--dark-muted)/0.2)] to-transparent" />
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-none px-5 py-5">
            {loading && !content && (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <BrainCircuit className="w-8 h-8 text-orange-500 animate-pulse" />
                <p className="text-sm text-[hsl(var(--dark-muted))]">Montando linha do tempo...</p>
              </div>
            )}
            {content && (
              <div className="prose prose-sm prose-invert max-w-none text-[hsl(var(--dark-text))] prose-headings:text-orange-700 dark:prose-headings:text-orange-400 prose-strong:text-orange-700 dark:prose-strong:text-orange-300 prose-p:text-sm prose-p:leading-[1.8] prose-p:my-4 prose-li:marker:text-orange-500 prose-h2:border-b prose-h2:border-orange-500/20 prose-h2:pb-2 prose-table:w-full prose-table:min-w-[540px] prose-table:border prose-table:border-black/10 dark:prose-table:border-white/15 prose-tr:even:bg-black/[0.03] dark:prose-tr:even:bg-white/[0.02] prose-table:text-[13px] prose-th:bg-orange-500/10 prose-th:text-orange-700 dark:prose-th:text-orange-300 prose-th:px-3 prose-th:py-3 prose-th:border prose-th:border-black/10 dark:prose-th:border-white/15 prose-td:px-3 prose-td:py-3 prose-td:border prose-td:border-black/10 dark:prose-td:border-white/15 prose-hr:my-8 prose-hr:border-black/10 dark:prose-hr:border-white/10 prose-ul:my-4 prose-ol:my-4 prose-li:my-2 prose-table:my-6 prose-mark:bg-orange-400/25 prose-mark:text-orange-900 dark:prose-mark:text-orange-100 prose-mark:px-1 prose-mark:rounded">
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} rehypePlugins={[rehypeRaw, [rehypeSanitize, aiSanitizeSchema]]} components={aiMarkdownComponents}>{normalizeAiMarkdown(content)}</ReactMarkdown>
              </div>
            )}
            {loading && content && (
              <div className="flex items-center gap-2 mt-4 px-3 py-2 rounded-xl bg-orange-500/5 border border-orange-500/10 w-fit">
                <Loader2 className="w-3 h-3 animate-spin text-orange-500" />
                <span className="text-xs text-orange-400">Escrevendo...</span>
              </div>
            )}
          </div>
          {!loading && content && (
            <div className="px-5 py-3 border-t border-[hsl(var(--dark-muted)/0.1)] flex-shrink-0">
              <p className="text-[10px] text-center text-[hsl(var(--dark-muted)/0.5)]">
                ✨ Linha do Tempo • Bíblia do Atalaia
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <ShareMenu text={shareText} open={shareOpen} onClose={() => setShareOpen(false)} />
    </>
  );
};

export default AITimeline;
