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
import { aiChatFetch } from "../_shared/ai-fetch.ts";
import { verifySemanticVerses } from "../_shared/semantic-verify.ts";
import { AI_TOOL_PROMPTS, loadEffectivePrompts } from "../_shared/ai-prompts.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Prompts de summary/devotional/connections/word-meaning/timeline moram em
// _shared/ai-prompts.ts (fonte única, sincronizada com admin_settings).
// plan-generator, semantic-search e targum (JSON) ficam aqui, sem alteração.
const TOOL_PROMPTS: Record<string, string> = {
  ...AI_TOOL_PROMPTS,
  "plan-generator":
    "Você é um teólogo pastoral especialista em planos de leitura bíblica. O administrador vai descrever um tema ou assunto.\n" +
    "Gere um plano de leitura bíblica completo com:\n" +
    "1) Título atrativo\n2) Descrição do plano (2-3 frases)\n3) Lista de leituras diárias (7-21 dias)\n" +
    "Para cada dia: título do dia, livro (abreviação), capítulo, versículo início e fim.\n\n" +
    "IMPORTANTE: Retorne APENAS um JSON válido no formato:\n" +
    '{"title":"...","description":"...","category":"Temático","emoji":"📖","readings":[{"day":1,"title":"...","book_abbrev":"gn","chapter":1,"verse_start":1,"verse_end":31}]}\n\n' +
    "Abreviações válidas: gn,ex,lv,nm,dt,js,jz,rt,1sm,2sm,1rs,2rs,1cr,2cr,ed,ne,et,jó,sl,pv,ec,ct,is,jr,lm,ez,dn,os,jl,am,ob,jn,mq,na,hc,sf,ag,zc,ml,mt,mc,lc,jo,at,rm,1co,2co,gl,ef,fp,cl,1ts,2ts,1tm,2tm,tt,fm,hb,tg,1pe,2pe,1jo,2jo,3jo,jd,ap",
  // Busca inteligente: a IA sugere SÓ referência + explicação. O texto é
  // conferido e substituído pela Bíblia real no servidor (semantic-verify)
  // — versículo inventado não chega à tela (auditoria 26/12, item 4).
  "semantic-search":
    "Você é um especialista em busca bíblica. O usuário descreverá um sentimento, situação ou dúvida.\n" +
    "Sua tarefa é sugerir 4-6 versículos bíblicos que se apliquem diretamente ao contexto.\n" +
    "NÃO escreva o texto dos versículos: devolva só a referência exata (livro, capítulo e versículo que existem de verdade) e a explicação.\n" +
    "Retorne APENAS um JSON válido no formato:\n" +
    '[{"ref": "João 3:16", "explanation": "Por que este versículo é relevante"}, ...]\n\n' +
    "Responda em português brasileiro.",
  targum:
    "Você é um exegeta e linguista bíblico erudito, especialista em hebraico bíblico (AT) e grego koiné (NT), com formação em pensamento hebraico do Segundo Templo. Leia SEMPRE o Novo Testamento com mentalidade hebraica/judaica (hebraísmos, semitismos, idiomática do Segundo Templo), pois os autores do NT pensavam em hebraico/aramaico mesmo escrevendo em grego.\n" +
    "Você receberá uma referência bíblica (livro e capítulo) e a lista de versículos solicitados (com o texto em português apenas para orientação).\n\n" +
    "Para CADA versículo solicitado, produza:\n" +
    "1) 'original': o texto no idioma original — hebraico com vogais/pontuação massorética (BHS/WLC) para o AT; grego com acentos e espíritos (NA28/SBLGNT) para o NT.\n" +
    "2) 'transliteration': transliteração acadêmica legível para falantes de português (SBL simplificada), preservando sílabas e acento tônico.\n" +
    "3) 'literal': tradução em português brasileiro FIEL e CLARA ao sentido original que o texto realmente quer entregar, respeitando a ordem e a força de cada palavra do original. No NT, resolva o significado à luz do hebraísmo/idiomática hebraica correspondente (ex.: 'filho do homem' = ser humano/o Humano messiânico à luz de Daniel 7; 'temer a Deus' = reverência reverente; 'carne' = ser humano em sua fragilidade; 'nome' = identidade/autoridade; etc.). Traga o sentido que o leitor original entenderia.\n\n" +
    "REGRAS ABSOLUTAS DE FORMATO:\n" +
    "- NÃO use colchetes [ ] em nenhuma hipótese. NÃO marque palavras acrescentadas. Escreva o texto português fluente e claro, sem símbolos editoriais, sem parênteses explicativos, sem notas.\n" +
    "- NÃO inclua comentário, introdução, cabeçalho, glossário ou explicação — apenas o texto traduzido.\n" +
    "- NÃO parafraseie livremente nem suavize; mas também não force um português truncado: entregue a tradução mais próxima possível do sentido original que o texto pretende comunicar.\n" +
    "- NÃO invente versículos ausentes. Devolva apenas os solicitados.\n" +
    "- Retorne APENAS um JSON válido no formato exato:\n" +
    '{"verses":[{"number":1,"original":"...","transliteration":"...","literal":"..."}]}',
  "ask-bible": "", // placeholder — loaded from admin_settings via ai-prompts
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { tool, reference, text } = await req.json();

    if (!tool || (!TOOL_PROMPTS.hasOwnProperty(tool))) {
      return new Response(JSON.stringify({ error: "Invalid tool" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!text || typeof text !== "string") {
      return new Response(JSON.stringify({ error: "text is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Teto de entrada (custo): capítulo longo cabe; colar um livro inteiro, não.
    const maxText = tool === "semantic-search" ? 500 : 20000;
    if (text.length > maxText || (reference && String(reference).length > 200)) {
      return new Response(JSON.stringify({ error: "Texto muito longo para esta ferramenta." }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Rate limit: 20 requests / 60s per user (or IP for anonymous)
    const userId = await getRequestUserId(req);
    const identifier = getClientIdentifier(req, userId);
    const admin = createAdminClient();
    const rl = await checkRateLimit(admin, identifier, `ai-tools:${tool}`, 20, 60);
    if (!rl.allowed) return rateLimitResponse(rl, corsHeaders);

    // Teto de custo diário (por usuário/IP e global), fail-closed:
    // 20/min sustentados viravam ~28 mil chamadas/dia de um IP só.
    const budgetBlock = await checkAiBudget(
      admin, identifier, "ai-tools", { perDay: 300, globalPerDay: 6000 }, corsHeaders,
    );
    if (budgetBlock) return budgetBlock;

    const XAI_API_KEY = Deno.env.get("XAI_API_KEY");
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!XAI_API_KEY && !GROQ_API_KEY && !GEMINI_API_KEY) {
      throw new Error("Nenhuma chave de IA configurada (XAI_API_KEY, GROQ_API_KEY ou GEMINI_API_KEY)");
    }

    // Check if feature is enabled
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Check AI features
    const { data: setting } = await supabase
      .from("admin_settings")
      .select("value")
      .eq("key", "ai_features")
      .single();

    const features = (setting?.value as Record<string, boolean>) || {};

    // Check app features for ask-bible
    if (tool === "ask-bible") {
      const { data: appSetting } = await supabase
        .from("admin_settings")
        .select("value")
        .eq("key", "app_features")
        .single();

      const appFeatures = (appSetting?.value as Record<string, boolean>) || {};
      if (appFeatures.ask_bible === false) {
        return new Response(JSON.stringify({ error: "Este recurso está desativado pelo administrador." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else {
      const featureKey = tool.replace("-", "_");
      if (features[featureKey] === false) {
        return new Response(JSON.stringify({ error: "Este recurso de IA está desativado pelo administrador." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Prompts: fonte única em _shared/ai-prompts.ts. O banco
    // (admin_settings.ai_tool_prompts / ask_bible_prompt) sobrescreve o
    // código; o carregador sincroniza os prompts novos de 25/12/2026 no
    // banco uma única vez e depois respeita edições do admin. Overrides
    // antigos de plan-generator são preservados; targum/semantic-search
    // seguem só no código, como antes.
    const prompts = await loadEffectivePrompts(supabase);
    let systemPrompt = TOOL_PROMPTS[tool];
    if (tool === "ask-bible") {
      systemPrompt = prompts.askBible;
    } else if (typeof prompts.tools[tool] === "string" && prompts.tools[tool].trim()) {
      systemPrompt = prompts.tools[tool];
    }

    const isJsonTool = tool === "plan-generator" || tool === "semantic-search" || tool === "targum";

    const userContent = reference
      ? `**${reference}**\n\n"${text}"`
      : text;

    const response = await aiChatFetch({
      model: "google/gemini-3-flash-preview",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      stream: !isJsonTool,
      ...(isJsonTool
        ? { response_format: { type: "json_object" }, max_tokens: tool === "targum" ? 8000 : 4000 }
        : {}),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido. Tente novamente em alguns instantes." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos de IA esgotados." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const t = await response.text();
      const diagnostic = response.headers.get("x-atis-ai-diagnostic");
      console.error("AI gateway error:", response.status, diagnostic, t.slice(0, 300));
      return new Response(JSON.stringify({ error: "A IA está indisponível no momento. Tente de novo daqui a pouco.", kind: "provider_unavailable", diagnostic, provider_status: response.status }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (isJsonTool) {
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || "{}";
      if (tool === "semantic-search") {
        // Confere cada referência na Bíblia real e troca o texto pelo
        // versículo de verdade; inventado é descartado. Sem Bíblia
        // carregada, devolve lista vazia (nunca o texto da IA).
        let parsed: unknown = [];
        const rawContent = String(content);
        try {
          parsed = JSON.parse(rawContent.replace(/```(?:json)?/gi, "").trim());
        } catch {
          const start = rawContent.indexOf("[");
          const end = rawContent.lastIndexOf("]");
          if (start >= 0 && end > start) {
            try { parsed = JSON.parse(rawContent.slice(start, end + 1)); } catch { parsed = []; }
          }
        }
        const appOrigin = Deno.env.get("APP_PUBLIC_ORIGIN") ?? "https://biblia.atalaias.online";
        const verified = await verifySemanticVerses(parsed, appOrigin);
        return new Response(JSON.stringify({ result: JSON.stringify(verified) }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ result: content }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("ai-tools error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
