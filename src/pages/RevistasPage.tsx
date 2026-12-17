import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ChevronRight, ChevronLeft, FolderOpen, Library, Loader2, BookOpen, Calendar, Quote, MessageSquare, Music, Share2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import PageHead from "@/components/PageHead";
import RevistaReader, { PDFJS_LIB_URL, PDFJS_WORKER_URL } from "@/components/RevistaReader";
import EstudoAudioPlayer from "@/components/EstudoAudioPlayer";
import ShareMenu from "@/components/ShareMenu";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useBackHandler } from "@/hooks/useBackHandler";
import { useStepHistory } from "@/hooks/useStepHistory";
import {
  parseBibliotecaStep,
  serializeBibliotecaStep,
  seedChainForEstudo,
  seedChainForPasta,
  pastaStep,
  estudoStep,
  categoriasStep,
} from "@/lib/bibliotecaSteps";

const RevistasPage = () => {
  const [shareText, setShareText] = useState("");
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [openAulaId, setOpenAulaId] = useState<string | null>(null);
  const { isAdmin } = useIsAdmin();
  const queryClient = useQueryClient();

  // Navegação como app: pastas -> subpastas/Todas -> estudo -> leitor são
  // passos de histórico com URL (?pasta=, ?estudo=, &leitor=1). Avançar
  // empilha, voltar (sistema ou botão interno) anda exatamente um passo.
  const { step, go, goChain, seed, replace, back, locationState } = useStepHistory({
    parse: parseBibliotecaStep,
    serialize: serializeBibliotecaStep,
  });
  const selectedCategory =
    step.kind === "pasta" ? step.pasta : step.kind === "estudo" ? step.pasta : null;

  // Diálogo de lição aberto: o voltar fecha o diálogo antes de sair do estudo.
  useBackHandler(openAulaId !== null, () => setOpenAulaId(null));

  // Passo da primeira renderização + tamanho do histórico na entrada:
  // servem para semear a pilha só de quem caiu direto num passo fundo
  // (deep-link /e/<slug> ou URL copiada), nunca de quem navegou por dentro.
  const initialStepRef = useRef(step);
  const enteredFreshRef = useRef(
    typeof window !== "undefined" && window.history.length <= 1,
  );
  const seededRef = useRef(false);

  // Compartilhar estudo com link curto /e/<slug>, no padrão dos versículos (/v/).
  const handleShareEstudo = async (estudo: any) => {
    const slug = String(estudo.id).slice(0, 6);
    const url = `https://biblia.atalaias.online/e/${slug}`;
    // Texto curto + URL no campo próprio: é o que faz o WhatsApp montar
    // o cartão com o preview (título/descrição/arte vêm do og: do link).
    const text = `📖 ${estudo.title} — Biblioteca de Estudos\n${url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: estudo.title, text, url });
        return;
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Link do estudo copiado para compartilhar");
    } catch {
      setShareText(text);
      setShowShareMenu(true);
    }
  };


  // ID do vídeo do YouTube a partir da URL salva no estudo.
  const youtubeIdOf = (url?: string | null) => {
    if (!url) return null;
    const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : null;
  };

  // Categoria do estudo (registros antigos podem vir sem categoria).
  const categoryOf = (estudo: any) => estudo?.category?.trim() || "Parábolas de Jesus";
  // Subpastas por tema: categoria no formato "Pasta/Subpasta" (ex.: "Parábolas de Jesus/Reino de Deus").
  const categoryLabel = (estudo: any) => categoryOf(estudo).split("/").map((s: string) => s.trim()).join(" · ");


  // Pasta virtual "Todas as Parábolas": reúne os estudos das subpastas de tema
  // numa lista só, na ordem da lista de 38 parábolas (pedido do Rômulo, 15/12/2026).
  const TODAS_AS_PARABOLAS = "Todas as Parábolas";
  const ORDEM_PARABOLAS: Record<string, number> = {
    "O Semeador": 1,
    "O Trigo e o Joio": 2,
    "A Semente de Mostarda": 3,
    "O Fermento": 4,
    "O Tesouro Escondido": 5,
    "A Pérola de Grande Valor": 6,
    "A Rede": 7,
    "A Ovelha Perdida": 8,
    "A Moeda Perdida": 9,
    "O Filho Pródigo": 10,
    "Os Dois Devedores": 11,
    "O Amigo à Meia-Noite": 12,
    "A Viúva Persistente": 13,
    "O Fariseu e o Publicano": 14,
    "Os Talentos": 15,
    "As Dez Minas": 16,
    "O Servo Fiel e o Servo Mau": 17,
    "O Rico Insensato": 18,
    "O Administrador Astuto": 19,
    "O Bom Samaritano": 20,
    "O Servo que Não Perdoou": 21,
    "Os Dois Filhos": 22,
    "Os Lavradores Maus": 23,
    "O Banquete de Casamento": 24,
    "As Ovelhas e os Bodes": 25,
    "O Rico e Lázaro": 26,
    "A Figueira Estéril": 27,
    "Os Dois Construtores": 28,
    "A Torre e o Rei em Guerra": 29,
    "A Lâmpada debaixo do Cesto": 30,
    "A Lâmpada Debaixo do Cesto": 30,
    "O Pano Novo em Roupa Velha": 31,
    "O Vinho Novo em Odres Velhos": 32,
    "As Dez Virgens": 33,
    "Os Servos Vigilantes": 34,
    "O Porteiro": 35,
    "A Semente que Cresce Sozinha": 36,
    "Os Trabalhadores da Vinha": 37,
    "Os Servos Inúteis": 38
  };
  const ordemDaParabola = (estudo: any) => ORDEM_PARABOLAS[estudo?.title?.trim()] ?? 999;

  // Admin: define este estudo como destaque do dia (desmarca os outros).
  const handleSetFeatured = async (estudo: any) => {
    if (estudo.is_featured) {
      // Destaque é opcional: tocar de novo remove e a Biblioteca fica sem banner.
      // @ts-ignore
      const { error } = await supabase
        .from("admin_revistas")
        .update({ is_featured: false })
        .eq("id", estudo.id);
      if (error) { toast.error("Erro ao remover o destaque"); return; }
      toast.success("Destaque removido — a Biblioteca fica sem estudo em destaque");
      queryClient.setQueryData(["revistas-ativas"], (old: any) =>
        Array.isArray(old) ? old.map((r: any) => (r.id === estudo.id ? { ...r, is_featured: false } : r)) : old,
      );
      queryClient.invalidateQueries({ queryKey: ["revistas-ativas"] });
      return;
    }
    // @ts-ignore
    const { error: clearError } = await supabase
      .from("admin_revistas")
      .update({ is_featured: false })
      .eq("is_featured", true);
    if (clearError) { toast.error("Erro ao definir o destaque"); return; }
    // @ts-ignore
    const { error } = await supabase
      .from("admin_revistas")
      .update({ is_featured: true })
      .eq("id", estudo.id);
    if (error) { toast.error("Erro ao definir o destaque"); return; }
    toast.success(`"${estudo.title}" agora é o estudo em destaque`);
    queryClient.setQueryData(["revistas-ativas"], (old: any) =>
      Array.isArray(old)
        ? old.map((r: any) => ({ ...r, is_featured: r.id === estudo.id }))
        : old,
    );
    queryClient.invalidateQueries({ queryKey: ["revistas-ativas"] });
  };

  const { data: revistas, isLoading } = useQuery({
    queryKey: ["revistas-ativas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("admin_revistas")
        .select("*")
        .eq("is_active", true)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
  });

  // Estudo e leitor derivados do passo da URL (recarregar reabre no passo).
  const selectedRevista =
    step.kind === "estudo"
      ? (revistas || []).find((r: any) => r.id === step.estudoId) || null
      : null;
  const readerOpen = step.kind === "estudo" && step.leitor && !!selectedRevista?.pdf_url;

  const { data: aulas } = useQuery({
    queryKey: ["revistas-aulas", selectedRevista?.id],
    queryFn: async () => {
      if (!selectedRevista?.id) return [];
      const { data, error } = await supabase
        .from("revista_aulas")
        .select("*")
        .eq("revista_id", selectedRevista.id)
        .order("lesson_number");
      if (error) throw error;
      return data;
    },
    enabled: !!selectedRevista?.id,
  });

  // Offline: ao abrir a página com internet, pré-baixa em segundo plano os
  // PDFs das revistas + o leitor (PDF.js) para o cache persistente do app.
  // Depois disso, o leitor funciona sem internet.
  useEffect(() => {
    if (!revistas || revistas.length === 0) return;
    if (!("serviceWorker" in navigator)) return;
    const urls = [
      ...revistas.map((r: any) => r.pdf_url).filter(Boolean),
      PDFJS_LIB_URL,
      PDFJS_WORKER_URL,
    ];
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: "PRECACHE_URLS", urls });
      })
      .catch(() => {});
  }, [revistas]);

  // Deep-link (link curto /e/<slug> ou URL copiada de um passo fundo):
  // semeia a pilha pai->filho para cada voltar andar um passo —
  // leitor -> estudo -> subpasta do tema -> subpastas -> categorias —
  // em vez de sair da Biblioteca. Quem navegou por dentro já tem a
  // pilha real e não é semeado; recarregar também não (a entrada
  // semeada carrega __stepSeeded e o histórico sobrevive ao reload).
  useEffect(() => {
    if (seededRef.current || !revistas || revistas.length === 0) return;
    if (serializeBibliotecaStep(step) !== serializeBibliotecaStep(initialStepRef.current)) return;
    if (step.kind === "categorias") return;
    const fromDeepLink = locationState?.seedBiblioteca === true;
    if (!fromDeepLink && !enteredFreshRef.current) return;
    if (locationState?.__stepSeeded) return;

    if (step.kind === "estudo") {
      const estudo = revistas.find((r: any) => r.id === step.estudoId);
      if (!estudo) return;
      seededRef.current = true;
      seed(seedChainForEstudo(categoryOf(estudo), estudo.id, step.leitor && !!estudo.pdf_url));
    } else {
      seededRef.current = true;
      seed(seedChainForPasta(step.pasta));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revistas, step, locationState]);

  // URL de estudo que não existe mais: volta para as categorias sem
  // empilhar passo morto no histórico.
  useEffect(() => {
    if (step.kind !== "estudo" || !revistas || revistas.length === 0) return;
    if (!revistas.some((r: any) => r.id === step.estudoId)) {
      replace(categoriasStep());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revistas, step]);

  const todasCategorias: string[] = [];
  (revistas || []).forEach((r: any) => {
    const c = categoryOf(r);
    if (!todasCategorias.includes(c)) todasCategorias.push(c);
  });
  // Pastas do nível atual: sem seleção = pastas principais; pasta principal com
  // subpastas (temas) = subpastas dela; senão, lista os estudos da pasta.
  const subpastasDaSelecionada = selectedCategory && !selectedCategory.includes("/") && selectedCategory !== TODAS_AS_PARABOLAS
    ? [
        ...(selectedCategory === "Parábolas de Jesus" ? [TODAS_AS_PARABOLAS] : []),
        ...todasCategorias.filter((c) => c.startsWith(selectedCategory + "/")),
      ]
    : [];
  const mostrandoPastas = !selectedCategory || subpastasDaSelecionada.length > 0;
  const categorias: string[] = !selectedCategory
    ? Array.from(new Set(todasCategorias.map((c) => c.split("/")[0].trim())))
    : subpastasDaSelecionada;
  const estudosDaPastaFn = (pasta: string) =>
    pasta === TODAS_AS_PARABOLAS
      ? (revistas || [])
          .filter((r: any) => categoryOf(r).startsWith("Parábolas de Jesus"))
          .slice()
          .sort((a: any, b: any) => ordemDaParabola(a) - ordemDaParabola(b))
      : (revistas || []).filter((r: any) => categoryOf(r) === pasta || categoryOf(r).startsWith(pasta + "/"));
  const featured = (revistas || []).find((r: any) => r.is_featured) || null; // destaque é opcional: sem nenhum marcado, sem banner
  const filteredRevistas = selectedCategory === TODAS_AS_PARABOLAS
    ? estudosDaPastaFn(TODAS_AS_PARABOLAS)
    : (revistas || []).filter((r: any) =>
        selectedCategory ? categoryOf(r) === selectedCategory : false
      );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="pb-20 min-h-screen">
      <PageHead title="Biblioteca de Estudos — A Bíblia do Atalaia" description="Estudos completos das parábolas de Jesus: contexto, versículo por versículo e aplicação para hoje." path="/estudos/revistas" />
      
      <div className="px-5 pt-8 max-w-4xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Library className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Biblioteca de Estudos</h1>
            <p className="text-sm text-zinc-300">Acervo do Ministério Atalaias de Betel</p>
          </div>
        </div>

        {!selectedRevista ? (
          revistas && revistas.length > 0 ? (
          <div>
            {featured && (
              <div className="relative overflow-hidden rounded-3xl bg-dark-card mb-6 border border-amber-400/30">
                {featured.image_url && (
                  <img src={featured.image_url} alt={featured.title} className="absolute inset-0 w-full h-full object-cover opacity-45" />
                )}
                {featured.image_url && (
                  <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/55 to-black/25" />
                )}
                <div className="relative p-5 flex gap-4">
                  {featured.image_url ? (
                    <img src={featured.image_url} alt={featured.title} className="w-28 h-40 object-cover rounded-xl shadow-lg shrink-0" />
                  ) : (
                    <div className="w-24 h-36 bg-primary/10 rounded-xl flex items-center justify-center shrink-0">
                      <Library className="w-10 h-10 text-primary/40" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <Badge className="bg-amber-400 text-zinc-950 border-none font-bold mb-2">
                      <Star className="w-3.5 h-3.5 mr-1 fill-current" /> Estudo em destaque
                    </Badge>
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-300 mb-1">{categoryLabel(featured)}</p>
                    <h2 className="font-bold text-2xl leading-tight mb-1">{featured.title}</h2>
                    <p className="text-sm text-zinc-100 line-clamp-3 mb-4">{featured.description}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        onClick={() => goChain(featured.pdf_url ? [estudoStep(null, featured.id, false), estudoStep(null, featured.id, true)] : [estudoStep(null, featured.id, false)])}
                        className="h-10 px-4 rounded-xl bg-amber-400 text-zinc-950 font-bold text-sm hover:bg-amber-300"
                      >
                        <BookOpen className="w-4 h-4 mr-2" /> Abrir estudo
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void handleShareEstudo(featured)}
                        className="h-10 px-4 rounded-xl font-bold text-sm bg-zinc-800 text-white border-zinc-400 hover:bg-zinc-700 hover:text-white"
                      >
                        <Share2 className="w-4 h-4 mr-2" /> Compartilhar
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {mostrandoPastas ? (
              <div>
                {selectedCategory && (
                  <button onClick={back} className="flex items-center gap-1 text-sm font-bold text-amber-300 mb-3">
                    <ChevronLeft className="w-4 h-4" /> Categorias
                  </button>
                )}
                <h2 className="font-bold text-lg mb-3">{selectedCategory ? selectedCategory.split("/").pop() : "Categorias"}</h2>
                <div className="grid grid-cols-2 gap-4">
                  {categorias.map((categoria) => {
                    const estudosDaPasta = estudosDaPastaFn(categoria);
                    const capa = estudosDaPasta.find((r: any) => r.image_url)?.image_url;
                    return (
                      <button
                        key={categoria}
                        onClick={() => go(pastaStep(categoria))}
                        className="relative overflow-hidden rounded-3xl bg-dark-card border border-amber-400/25 text-left hover:border-amber-400/50 transition-colors"
                      >
                        {capa && (
                          <img src={capa} alt={categoria} className="absolute inset-0 w-full h-full object-cover opacity-35" />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />
                        <div className="relative p-4 pt-16">
                          <FolderOpen className="w-7 h-7 text-amber-300 mb-2" />
                          <p className="font-bold text-white leading-tight">{categoria.split("/").pop()}</p>
                          <p className="text-sm text-zinc-200 mt-1">
                            {estudosDaPasta.length} {estudosDaPasta.length === 1 ? "estudo" : "estudos"}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <button
                  onClick={back}
                  className="flex items-center gap-1 text-sm font-bold text-amber-300 mb-3"
                >
                  <ChevronLeft className="w-4 h-4" /> {selectedCategory === TODAS_AS_PARABOLAS ? "Parábolas de Jesus" : selectedCategory?.includes("/") ? selectedCategory.split("/")[0].trim() : "Categorias"}
                </button>
                <h2 className="font-bold text-lg mb-3 flex items-center gap-2">
                  <FolderOpen className="w-5 h-5 text-amber-300" /> {selectedCategory?.split("/").pop()}
                </h2>

          <div className="grid gap-4">
            {filteredRevistas.map((revista: any) => (
              <div
                key={revista.id}
                onClick={() => go(estudoStep(selectedCategory, revista.id, false))}
                className="flex items-center gap-4 bg-dark-card p-4 rounded-2xl text-left hover:bg-dark-card-hover transition-colors group cursor-pointer"
              >
                {revista.image_url ? (
                  <img src={revista.image_url} alt={revista.title} className="w-20 h-28 object-cover rounded-lg shadow-sm" />
                ) : (
                  <div className="w-20 h-28 bg-primary/5 rounded-lg flex items-center justify-center">
                    <Library className="w-8 h-8 text-primary/40" />
                  </div>
                )}
                <div className="flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-0.5">{categoryLabel(revista)}{revista.is_featured ? " · ★ Destaque" : ""}</p>
                  <h2 className="font-bold text-lg mb-1">{selectedCategory === TODAS_AS_PARABOLAS && ordemDaParabola(revista) !== 999 ? `${ordemDaParabola(revista)}. ${revista.title}` : revista.title}</h2>
                  <p className="text-sm text-zinc-300 line-clamp-2 mb-3">{revista.description}</p>
                  <Badge variant="secondary" className="bg-amber-400/15 text-amber-300 border-none">
                    Abrir estudo
                  </Badge>
                </div>
                <button
                  aria-label={`Compartilhar ${revista.title}`}
                  onClick={(e) => { e.stopPropagation(); void handleShareEstudo(revista); }}
                  className="p-2 rounded-full text-zinc-100 hover:text-amber-300 hover:bg-white/10 transition-colors shrink-0"
                >
                  <Share2 className="w-5 h-5" />
                </button>
                <ChevronRight className="w-5 h-5 text-zinc-300 group-hover:text-amber-300 transition-colors shrink-0" />
              </div>
            ))}
            {filteredRevistas.length === 0 && (
              <p className="text-sm text-zinc-300 text-center py-8">Nenhum estudo nesta pasta ainda.</p>
            )}
          </div>
              </div>
            )}
          </div>
          ) : (
            <div className="flex flex-col items-center text-center py-16 px-6">
              <div className="relative mb-6">
                <div className="absolute inset-0 rounded-full bg-amber-400/20 blur-2xl scale-150" />
                <div className="relative w-20 h-20 rounded-3xl bg-gradient-to-br from-amber-400/20 to-amber-600/10 border border-amber-400/20 flex items-center justify-center">
                  <Library className="w-9 h-9 text-amber-600 dark:text-amber-400" />
                </div>
              </div>
              <h2 className="font-scripture text-2xl font-semibold mb-2">Nenhum estudo ainda</h2>
              <p className="text-sm text-dark-muted leading-relaxed max-w-xs">
                Os estudos aparecem aqui assim que forem publicados. Volte em breve.
              </p>
            </div>
          )
        ) : (
          <div>
            <Button 
              variant="ghost" 
              className="mb-6 -ml-2 text-dark-muted hover:text-foreground"
              onClick={back}
            >
              ← Voltar
            </Button>

            <div className="mb-8">
              <h2 className="text-xl font-bold mb-2">{selectedRevista.title}</h2>
              <p className="text-sm text-zinc-300">{selectedRevista.description}</p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {selectedRevista.pdf_url && (
                  <Button
                    onClick={() => step.kind === "estudo" && go(estudoStep(step.pasta, selectedRevista.id, true))}
                    className="h-11 px-5 rounded-xl bg-amber-400 text-zinc-950 font-bold text-sm hover:bg-amber-300 shadow-[0_8px_24px_-10px_rgba(251,191,36,0.7)]"
                  >
                    <BookOpen className="w-4 h-4 mr-2" /> Abrir estudo
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={() => void handleShareEstudo(selectedRevista)}
                  className="h-11 px-5 rounded-xl font-bold text-sm bg-zinc-800 text-white border-zinc-400 hover:bg-zinc-700 hover:text-white"
                >
                  <Share2 className="w-4 h-4 mr-2" /> Compartilhar
                </Button>
                {isAdmin && (
                  <Button
                    variant="outline"
                    onClick={() => void handleSetFeatured(selectedRevista)}
                    className="h-11 px-5 rounded-xl font-bold text-sm border-amber-400/50 text-amber-600 dark:text-amber-400"
                  >
                    <Star className={`w-4 h-4 mr-2 ${selectedRevista.is_featured ? "fill-current" : ""}`} />
                    {selectedRevista.is_featured ? "★ Remover destaque" : "★ Definir como destaque"}
                  </Button>
                )}
              </div>
            </div>

            {youtubeIdOf(selectedRevista.youtube_url) && (
              <div className="mb-8 flex items-center gap-4 bg-dark-card border border-amber-400/25 rounded-3xl p-4">
                {selectedRevista.image_url && (
                  <img src={selectedRevista.image_url} alt={selectedRevista.title} className="w-16 h-20 object-cover rounded-xl shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="font-bold text-base text-white leading-tight">Ouvir o estudo</h3>
                  <EstudoAudioPlayer title={selectedRevista.title} videoUrl={selectedRevista.youtube_url} />
                </div>
              </div>
            )}

            <RevistaReader
              open={readerOpen}
              onClose={back}
              pdfUrl={selectedRevista.pdf_url}
              title={selectedRevista.title}
              revistaId={selectedRevista.id}
              pageStart={selectedRevista.page_start}
              pageEnd={selectedRevista.page_end}
              youtubeUrl={selectedRevista.youtube_url}
            />

            {/* Lições só aparecem se o estudo tiver aulas de verdade.
                Estudo da Biblioteca é PDF + player: sem aulas, nada é
                renderizado (nem aviso, nem spinner). */}
            {aulas && aulas.length > 0 ? (
              <div className="grid gap-3">
                {aulas?.map((aula) => (
                  <Dialog
                    key={aula.id}
                    open={openAulaId === aula.id}
                    onOpenChange={(v) => setOpenAulaId(v ? aula.id : null)}
                  >
                    <DialogTrigger asChild>
                      <button className="flex items-center justify-between bg-dark-card p-4 rounded-xl text-left hover:bg-dark-card-hover transition-colors group">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary">
                            {aula.lesson_number}
                          </div>
                          <div>
                            <p className="text-xs text-primary font-medium uppercase tracking-wider">Lição {aula.lesson_number}</p>
                            <h3 className="font-bold">{aula.title}</h3>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-dark-muted group-hover:text-primary" />
                      </button>
                    </DialogTrigger>
                    <DialogContent className="max-w-4xl h-[90vh] p-0 overflow-hidden flex flex-col bg-background border-none">
                      <DialogHeader className="p-6 pb-2 shrink-0 border-b">
                        <div className="flex items-center gap-2 text-primary mb-1">
                          <BookOpen className="w-4 h-4" />
                          <span className="text-xs font-bold uppercase tracking-widest">Lição {aula.lesson_number}</span>
                        </div>
                        <DialogTitle className="text-2xl font-bold leading-tight">{aula.title}</DialogTitle>
                        {aula.date && (
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {aula.date}
                          </div>
                        )}
                      </DialogHeader>
                      <ScrollArea className="flex-1 p-6">
                        <div className="space-y-8 pb-10">
                          {/* Texto Áureo */}
                          {aula.golden_text && (
                            <div className="bg-primary/5 rounded-2xl p-5 border-l-4 border-primary italic relative">
                              <Quote className="absolute -top-3 -left-1 w-8 h-8 text-primary/10 rotate-180" />
                              <h4 className="text-xs font-bold text-primary uppercase tracking-wider mb-2">Texto Áureo</h4>
                              <p className="text-lg leading-relaxed">{aula.golden_text}</p>
                            </div>
                          )}

                          {/* Verdade Prática */}
                          {aula.practical_truth && (
                            <div className="bg-secondary/30 rounded-2xl p-5">
                              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Verdade Prática</h4>
                              <p className="text-md leading-relaxed">{aula.practical_truth}</p>
                            </div>
                          )}

                          {/* Leitura Diária */}
                          {aula.daily_readings && Object.keys(aula.daily_readings).length > 0 && (
                            <section>
                              <h4 className="flex items-center gap-2 text-md font-bold mb-4">
                                <Calendar className="w-5 h-5 text-primary" /> Leitura Diária
                              </h4>
                              <div className="grid gap-2">
                                {Object.entries(aula.daily_readings).map(([day, text]) => (
                                  <div key={day} className="flex gap-3 text-sm p-3 rounded-lg bg-muted/50">
                                    <span className="font-bold text-primary min-w-[70px]">{day}:</span>
                                    <span className="text-muted-foreground">{text as string}</span>
                                  </div>
                                ))}
                              </div>
                            </section>
                          )}

                          {/* Leitura Bíblica em Classe */}
                          {aula.bible_reading_in_class && (
                            <section>
                              <h4 className="flex items-center gap-2 text-md font-bold mb-4">
                                <BookOpen className="w-5 h-5 text-primary" /> Leitura Bíblica em Classe
                              </h4>
                              <div className="bg-muted p-5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap">
                                {aula.bible_reading_in_class}
                              </div>
                            </section>
                          )}

                          {/* Introdução */}
                          {aula.introduction && (
                            <section>
                              <h4 className="text-md font-bold mb-3">Introdução</h4>
                              <p className="text-muted-foreground leading-relaxed">{aula.introduction}</p>
                            </section>
                          )}

                          {/* Tópicos */}
                          {aula.topics && Array.isArray(aula.topics) && aula.topics.map((topic: any, idx: number) => (
                            <section key={idx} className="space-y-4">
                              <h4 className="text-lg font-bold text-primary border-b pb-2">{topic.title}</h4>
                              <div className="space-y-4">
                                {topic.points?.map((point: any, pIdx: number) => (
                                  <div key={pIdx} className="space-y-2">
                                    <h5 className="font-bold text-md">{point.title}</h5>
                                    <p className="text-muted-foreground leading-relaxed text-sm">{point.content}</p>
                                  </div>
                                ))}
                              </div>
                            </section>
                          ))}

                          {/* Conclusão */}
                          {aula.conclusion && (
                            <section className="bg-muted/30 p-6 rounded-2xl border-t-2 border-primary/20">
                              <h4 className="text-md font-bold mb-3">Conclusão</h4>
                              <p className="text-muted-foreground leading-relaxed">{aula.conclusion}</p>
                            </section>
                          )}

                          {/* Questões */}
                          {aula.questions && Array.isArray(aula.questions) && aula.questions.length > 0 && (
                            <section>
                              <h4 className="flex items-center gap-2 text-md font-bold mb-4">
                                <MessageSquare className="w-5 h-5 text-primary" /> Questões para Refletir
                              </h4>
                              <div className="space-y-3">
                                {aula.questions.map((q: string, qIdx: number) => (
                                  <div key={qIdx} className="flex gap-3 text-sm p-4 rounded-xl bg-muted/50 border border-muted">
                                    <span className="font-bold text-primary">{qIdx + 1}.</span>
                                    <p>{q}</p>
                                  </div>
                                ))}
                              </div>
                            </section>
                          )}

                          {/* Hinos Sugeridos */}
                          {aula.hinos_sugeridos && (
                            <section className="flex items-center gap-3 p-4 bg-primary/5 rounded-xl border border-primary/10">
                              <Music className="w-5 h-5 text-primary" />
                              <div className="text-sm">
                                <span className="font-bold block">Hinos Sugeridos</span>
                                <span className="text-muted-foreground">{aula.hinos_sugeridos}</span>
                              </div>
                            </section>
                          )}
                        </div>
                      </ScrollArea>
                    </DialogContent>
                  </Dialog>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
      <ShareMenu text={shareText} open={showShareMenu} onClose={() => setShowShareMenu(false)} />
    </div>
  );
};

export default RevistasPage;