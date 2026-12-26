import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  checkRateLimit,
  checkAiBudget,
  rateLimitResponse,
  getClientIdentifier,
  getRequestUserId,
  createAdminClient,
} from "../_shared/rate-limit.ts";
import { aiChatFetchWithProviders } from "../_shared/ai-fetch.ts";
import { loadEffectivePrompts } from "../_shared/ai-prompts.ts";

// Groq primeiro (rápido, raciocínio baixo), xAI e Gemini de fallback.
// Gemini primeiro travava: >120s sem headers e stream quebrando no meio
// (reproduzido em 25/12/2026) — e provedor pendurado nunca caía no fallback.
const PROVIDER_ORDER: ("groq" | "xai" | "gemini")[] = ["groq", "xai", "gemini"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json();
    const { reference, text, mode } = body;
    
    if (!reference || !text || typeof text !== "string" || typeof reference !== "string") {
      return new Response(JSON.stringify({ error: "reference and text are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Teto de entrada (custo): passagem longa cabe; livro inteiro, não.
    if (text.length > 20000 || reference.length > 200) {
      return new Response(JSON.stringify({ error: "Texto muito longo para esta ferramenta." }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Rate limit: 15 requests / 60s per user (or IP)
    const userId = await getRequestUserId(req);
    const identifier = getClientIdentifier(req, userId);
    const admin = createAdminClient();
    const rl = await checkRateLimit(admin, identifier, `exegetai:${mode ?? "exegesis"}`, 15, 60);
    if (!rl.allowed) return rateLimitResponse(rl, corsHeaders);

    // Teto de custo diário (por usuário/IP e global), fail-closed.
    const budgetBlock = await checkAiBudget(
      admin, identifier, "exegetai", { perDay: 200, globalPerDay: 4000 }, corsHeaders,
    );
    if (budgetBlock) return budgetBlock;

    const XAI_API_KEY = Deno.env.get("XAI_API_KEY");
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!XAI_API_KEY && !GROQ_API_KEY && !GEMINI_API_KEY) {
      throw new Error("Nenhuma chave de IA configurada");
    }

    const MODEL = "google/gemini-3.6-flash";

    if (mode === "image_prompt") {
      const response = await aiChatFetchWithProviders(
        {
          model: MODEL,
          messages: [
            {
              role: "system",
              content: "You are a creative assistant. Create ONE English keyword that best represents the spiritual setting of the given verse. Return ONLY the word, no other text.",
            },
            { role: "user", content: `Verse: ${reference} - "${text}"` },
          ],
        },
        PROVIDER_ORDER
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI error: ${response.status} ${errorText}`);
      }
      
      const data = await response.json();
      const keyword = data.choices[0].message.content.trim().toLowerCase().replace(/[^a-z]/g, "");
      
      // Use a fixed high-quality Unsplash image as fallback but with keyword-based search
      // To ensure it works, we'll use the most reliable Unsplash URL pattern
      const imageUrl = `https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80&sig=${Math.random()}`;
      
      // Actually, let's use a list of high-quality verified spiritual image IDs from Unsplash
      const spiritualImages = [
        "https://images.unsplash.com/photo-1438232992991-995b7058bbb3", // Light/Prayer
        "https://images.unsplash.com/photo-1490730141103-6cac27aaab94", // Sunset/Nature
        "https://images.unsplash.com/photo-1501183638710-841dd1904471", // Nature
        "https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05", // Landscape
        "https://images.unsplash.com/photo-1441974231531-c6227db76b6e", // Forest/Light
        "https://images.unsplash.com/photo-1469474968028-56623f02e42e", // Mountains
        "https://images.unsplash.com/photo-1501854140801-50d01698950b"  // Nature
      ];
      
      const randomImage = spiritualImages[Math.floor(Math.random() * spiritualImages.length)];
      const finalUrl = `${randomImage}?auto=format&fit=crop&w=1200&q=80&sig=${Math.random()}`;

      return new Response(JSON.stringify({ prompt: keyword, imageUrl: finalUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Default: Exegesis mode
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Prompts: fonte única em _shared/ai-prompts.ts. O banco
    // (admin_settings.exegetai_prompt) sobrescreve o código; o carregador
    // sincroniza os prompts novos de 25/12/2026 no banco uma única vez e
    // depois respeita edições do admin.
    const prompts = await loadEffectivePrompts(supabase);
    const systemPrompt = prompts.exegetai;

    // Sem stream do provedor: a resposta é conferida inteira aqui dentro
    // (completude + seções) e só então entregue ao app em SSE. Stream
    // direto quebrava no meio e o app mostrava exegese cortada/erro.
    const response = await aiChatFetchWithProviders(
      {
        model: MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Faça a exegese do seguinte texto bíblico:\n\n**${reference}**\n\n"${text}"`,
          },
        ],
        reasoning_effort: "low",
        max_tokens: 2600,
      },
      PROVIDER_ORDER
    );

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      const diagnostic = response.headers.get("x-atis-ai-diagnostic");
      const isRateLimit = response.status === 429 || (diagnostic?.includes(":429") ?? false);
      const kind = isRateLimit ? "rate_limit" : "provider_unavailable";
      const error = isRateLimit
        ? "Muita gente usando agora. Tente de novo em 1 minuto."
        : "A IA está indisponível no momento. Tente de novo daqui a pouco.";
      console.error("exegetai provider error:", response.status, diagnostic, detail);
      return new Response(
        JSON.stringify({ error, kind, diagnostic, provider_status: response.status }),
        {
          status: isRateLimit ? 429 : 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const data = await response.json().catch(() => null);
    const content: string = data?.choices?.[0]?.message?.content ?? "";
    const sections = (content.match(/^## /gm) ?? []).length;
    if (content.trim().length < 800 || sections < 4) {
      console.error("exegetai incomplete content:", content.length, "chars,", sections, "sections");
      return new Response(
        JSON.stringify({
          error: "A IA respondeu incompleto agora. Tente de novo daqui a pouco.",
          kind: "provider_unavailable",
          diagnostic: `incomplete:${content.length}chars:${sections}sections`,
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Entrega em SSE no formato que o app já lê, em pedaços.
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < content.length; i += 400) {
          const chunk = content.slice(i, i + 400);
          controller.enqueue(encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`,
          ));
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("exegetai error:", e);
    return new Response(
      JSON.stringify({
        error: "Não consegui falar com a IA agora. Tente de novo daqui a pouco.",
        kind: "network",
        diagnostic: e instanceof Error ? e.message.slice(0, 300) : "Unknown error",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
