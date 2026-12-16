import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import PageHead from "@/components/PageHead";

/**
 * Resolve um slug curto de estudo (/e/:slug) e redireciona para a
 * Biblioteca de Estudos já abrindo o estudo no leitor.
 *
 * O slug são os 6 primeiros caracteres do id (uuid) do estudo em
 * admin_revistas — mesmo padrão curto dos versículos (/v/:slug),
 * sem tabela nova: busca os estudos ativos e casa pelo prefixo do id.
 */
const EstudoShareRedirect = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [estudo, setEstudo] = useState<any>(null);

  useEffect(() => {
    if (!slug) {
      setError("Link inválido.");
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      const { data, error: qerr } = await supabase
        .from("admin_revistas")
        .select("id, title, description, image_url, category, pdf_url")
        .eq("is_active", true);

      if (cancelled) return;

      const found = (data ?? []).find((r: any) =>
        String(r.id).toLowerCase().startsWith(slug.toLowerCase()),
      );

      if (qerr || !found) {
        setError("Estudo não encontrado ou link expirado.");
        return;
      }

      setEstudo(found);

      // Delay redirect to allow meta tags to be read by simple crawlers
      // though Helmet works best for JS-enabled ones.
      // Abre direto no leitor (como antes) e marca seedBiblioteca: a
      // Biblioteca semeia a pilha categorias -> pasta -> subpasta ->
      // estudo -> leitor, para cada voltar andar um passo.
      timer = setTimeout(() => {
        if (!cancelled) {
          navigate(
            `/estudos/revistas?estudo=${found.id}${found.pdf_url ? "&leitor=1" : ""}`,
            { replace: true, state: { seedBiblioteca: true } },
          );
        }
      }, 500);
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [slug, navigate]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4">
      <PageHead
        title={
          estudo
            ? `${estudo.title} — Biblioteca de Estudos`
            : "Abrindo estudo — Biblioteca de Estudos"
        }
        description={
          estudo?.description ||
          "Estudos completos das parábolas de Jesus: contexto, versículo por versículo e aplicação para hoje."
        }
        image={estudo?.image_url || undefined}
        path={`/e/${slug ?? ""}`}
        noindex={!estudo}
      />
      {error ? (
        <>
          <p className="text-sm text-destructive font-semibold">{error}</p>
          <button
            onClick={() => navigate("/estudos/revistas", { replace: true })}
            className="text-sm text-primary underline"
          >
            Ir para a Biblioteca de Estudos
          </button>
        </>
      ) : (
        <>
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <p className="text-sm text-dark-muted">Abrindo estudo…</p>
        </>
      )}
    </div>
  );
};

export default EstudoShareRedirect;
