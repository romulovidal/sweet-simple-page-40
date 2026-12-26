// Modo Targum — tradução fiel do capítulo, ancorada palavra a palavra.
//
// Recebe { book: apiAbbrev, chapter, verses?: number[] } (lote de até 20
// versículos; o app pede 15 por vez). Original e transliteração NUNCA vêm
// da IA: a função baixa o JSON estático do livro servido no deploy
// (/targum/<livro>/<capítulo>.json, dado STEPBible CC BY 4.0) e monta o pedido com
// original + transliteração + lema + Strong + morfologia de cada palavra.
// A IA devolve SÓ a tradução em português por versículo.
//
// Cache permanente: tabela public.targum_cache (migration
// 20261225190000_targum_cache.sql). Enquanto a migration não for aplicada
// no banco, o cache cai para admin_settings (chave targum_cache:<livro>:
// <capítulo>, escrita com service role) — mesmo comportamento para o app;
// quando a tabela existir, ela passa a ser usada automaticamente.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiChatFetch } from "../_shared/ai-fetch.ts";
import {
  checkRateLimit,
  checkAiBudget,
  rateLimitResponse,
  getClientIdentifier,
  getRequestUserId,
  createAdminClient,
} from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const APP_ORIGIN =
  Deno.env.get("APP_PUBLIC_ORIGIN") ?? "https://biblia.atalaias.online";

// apiAbbrev do app -> arquivo/código do dado Targum (ordem canônica 1-66).
const BOOKS: Record<string, { code: string; testament: string }> = {
  "gn": { code: "Gen", testament: "AT" },
  "ex": { code: "Exo", testament: "AT" },
  "lv": { code: "Lev", testament: "AT" },
  "nm": { code: "Num", testament: "AT" },
  "dt": { code: "Deu", testament: "AT" },
  "js": { code: "Jos", testament: "AT" },
  "jz": { code: "Jdg", testament: "AT" },
  "rt": { code: "Rut", testament: "AT" },
  "1sm": { code: "1Sa", testament: "AT" },
  "2sm": { code: "2Sa", testament: "AT" },
  "1rs": { code: "1Ki", testament: "AT" },
  "2rs": { code: "2Ki", testament: "AT" },
  "1cr": { code: "1Ch", testament: "AT" },
  "2cr": { code: "2Ch", testament: "AT" },
  "ed": { code: "Ezr", testament: "AT" },
  "ne": { code: "Neh", testament: "AT" },
  "et": { code: "Est", testament: "AT" },
  "job": { code: "Job", testament: "AT" },
  "sl": { code: "Psa", testament: "AT" },
  "pv": { code: "Pro", testament: "AT" },
  "ec": { code: "Ecc", testament: "AT" },
  "ct": { code: "Sng", testament: "AT" },
  "is": { code: "Isa", testament: "AT" },
  "jr": { code: "Jer", testament: "AT" },
  "lm": { code: "Lam", testament: "AT" },
  "ez": { code: "Ezk", testament: "AT" },
  "dn": { code: "Dan", testament: "AT" },
  "os": { code: "Hos", testament: "AT" },
  "jl": { code: "Jol", testament: "AT" },
  "am": { code: "Amo", testament: "AT" },
  "ob": { code: "Oba", testament: "AT" },
  "jn": { code: "Jon", testament: "AT" },
  "mq": { code: "Mic", testament: "AT" },
  "na": { code: "Nam", testament: "AT" },
  "hc": { code: "Hab", testament: "AT" },
  "sf": { code: "Zep", testament: "AT" },
  "ag": { code: "Hag", testament: "AT" },
  "zc": { code: "Zec", testament: "AT" },
  "ml": { code: "Mal", testament: "AT" },
  "mt": { code: "Mat", testament: "NT" },
  "mc": { code: "Mrk", testament: "NT" },
  "lc": { code: "Luk", testament: "NT" },
  "jo": { code: "Jhn", testament: "NT" },
  "at": { code: "Act", testament: "NT" },
  "rm": { code: "Rom", testament: "NT" },
  "1co": { code: "1Co", testament: "NT" },
  "2co": { code: "2Co", testament: "NT" },
  "gl": { code: "Gal", testament: "NT" },
  "ef": { code: "Eph", testament: "NT" },
  "fp": { code: "Php", testament: "NT" },
  "cl": { code: "Col", testament: "NT" },
  "1ts": { code: "1Th", testament: "NT" },
  "2ts": { code: "2Th", testament: "NT" },
  "1tm": { code: "1Ti", testament: "NT" },
  "2tm": { code: "2Ti", testament: "NT" },
  "tt": { code: "Tit", testament: "NT" },
  "fm": { code: "Phm", testament: "NT" },
  "hb": { code: "Heb", testament: "NT" },
  "tg": { code: "Jas", testament: "NT" },
  "1pe": { code: "1Pe", testament: "NT" },
  "2pe": { code: "2Pe", testament: "NT" },
  "1jo": { code: "1Jn", testament: "NT" },
  "2jo": { code: "2Jn", testament: "NT" },
  "3jo": { code: "3Jn", testament: "NT" },
  "jd": { code: "Jud", testament: "NT" },
  "ap": { code: "Rev", testament: "NT" },
};

type Word = [string, string, string, string, string, string?];
interface VerseData { v: number; title?: boolean; w: Word[] }

const SYSTEM_PROMPT =
  "Você é um exegeta e linguista bíblico erudito, especialista em hebraico bíblico, aramaico bíblico e grego koiné, com formação em pensamento hebraico do Segundo Templo. Leia SEMPRE o Novo Testamento com mentalidade hebraica/judaica (hebraísmos, semitismos, idiomática do Segundo Templo), pois os autores do NT pensavam em hebraico/aramaico mesmo escrevendo em grego.\n" +
  "Você receberá versículos no idioma original, palavra a palavra, cada palavra com transliteração, lema (forma de dicionário), Strong e morfologia. Traduza SOMENTE a partir destas palavras: não acrescente nem omita sentido, não traduza de memória nem copie tradução existente.\n\n" +
  "Para CADA versículo recebido, produza 't': tradução em português brasileiro FIEL e CLARA ao sentido original que o texto realmente quer entregar, respeitando a ordem, o tempo verbal, as pessoas e a força de cada palavra (sufixos, preposições e conjunções incluídos). No NT, resolva o significado à luz do hebraísmo/idiomática hebraica correspondente (ex.: 'filho do homem' = ser humano/o Humano messiânico à luz de Daniel 7; 'temer a Deus' = reverência reverente; 'carne' = ser humano em sua fragilidade; 'nome' = identidade/autoridade). Traga o sentido que o leitor original entenderia.\n\n" +
  "REGRAS ABSOLUTAS:\n" +
  "- NÃO use colchetes [ ] em nenhuma hipótese. NÃO marque palavras acrescentadas. Português fluente e claro, sem símbolos editoriais, sem parênteses explicativos, sem notas.\n" +
  "- NÃO inclua comentário, introdução, cabeçalho ou explicação — apenas a tradução de cada versículo.\n" +
  "- NÃO parafraseie livremente nem suavize; mas também não force um português truncado.\n" +
  "- Nome divino יהוה: traduza por 'o SENHOR' (caixa alta), como nas traduções fiéis em português.\n" +
  "- Devolva TODOS os versículos recebidos, com o mesmo número 'v' (o título do salmo é v=0).\n" +
  "- Retorne APENAS um JSON válido no formato exato:\n" +
  '{"verses":[{"v":1,"t":"..."}]}';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function cacheKey(code: string, chapter: number) {
  return `targum_cache:${code}:${chapter}`;
}

type CacheMap = Map<number, { translation: string; model?: string }>;

async function readCache(
  supabase: ReturnType<typeof createClient>,
  code: string,
  chapter: number,
): Promise<{ cache: CacheMap; source: "table" | "settings" | "none" }> {
  const cache: CacheMap = new Map();
  const { data, error } = await supabase
    .from("targum_cache")
    .select("verse, translation, model")
    .eq("book_code", code)
    .eq("chapter", chapter);
  if (!error && Array.isArray(data)) {
    for (const row of data as { verse: number; translation: string; model?: string }[]) {
      if (row.translation) cache.set(row.verse, { translation: row.translation, model: row.model });
    }
    return { cache, source: "table" };
  }
  // Tabela ainda não aplicada: cache permanente em admin_settings.
  const { data: setting } = await supabase
    .from("admin_settings")
    .select("value")
    .eq("key", cacheKey(code, chapter))
    .maybeSingle();
  const verses = (setting?.value as { verses?: Record<string, { t: string; model?: string }> })
    ?.verses;
  if (verses && typeof verses === "object") {
    for (const [v, entry] of Object.entries(verses)) {
      if (entry?.t) cache.set(Number(v), { translation: entry.t, model: entry.model });
    }
    return { cache, source: "settings" };
  }
  return { cache, source: "none" };
}

async function writeCache(
  supabase: ReturnType<typeof createClient>,
  code: string,
  chapter: number,
  fresh: { v: number; translation: string }[],
  model: string,
  provider: string,
  existing: CacheMap,
): Promise<"table" | "settings"> {
  const rows = fresh.map((f) => ({
    book_code: code,
    chapter,
    verse: f.v,
    translation: f.translation,
    model,
    provider,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase
    .from("targum_cache")
    .upsert(rows, { onConflict: "book_code,chapter,verse" });
  if (!error) return "table";

  const merged: Record<string, { t: string; model?: string }> = {};
  for (const [v, entry] of existing) merged[String(v)] = { t: entry.translation, model: entry.model };
  for (const f of fresh) merged[String(f.v)] = { t: f.translation, model };
  const { error: settingsError } = await supabase
    .from("admin_settings")
    .upsert(
      {
        key: cacheKey(code, chapter),
        value: { verses: merged, provider, updated_at: new Date().toISOString() },
      },
      { onConflict: "key" },
    );
  if (settingsError) {
    console.error("[targum-chapter] falha ao gravar cache:", settingsError.message);
  }
  return "settings";
}

function versePromptLine(verse: VerseData): string {
  const words = verse.w
    .map((w) => {
      const [original, translit, lemma, strong, morph, lang] = w;
      const extra = lang === "arc" ? "; aramaico" : "";
      return `${original} [${translit}; lema ${lemma}; ${strong}; ${morph}${extra}]`;
    })
    .join(" | ");
  return `v=${verse.v}${verse.title ? " (título do salmo)" : ""}: ${words}`;
}

function parseTranslations(content: string): Map<number, string> {
  const out = new Map<number, string>();
  const cleaned = content.replace(/```(?:json)?/gi, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return out;
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return out;
    }
  }
  const rows = Array.isArray(parsed)
    ? parsed
    : (parsed as { verses?: unknown[] })?.verses;
  if (!Array.isArray(rows)) return out;
  for (const row of rows as { v?: unknown; t?: unknown; translation?: unknown }[]) {
    const v = Number(row?.v);
    const t = typeof row?.t === "string" ? row.t : row?.translation;
    if (Number.isInteger(v) && typeof t === "string" && t.trim()) {
      out.set(v, t.trim());
    }
  }
  return out;
}


// ── Validação anti-envenenamento do cache (auditoria 26/12, item 2) ──
// Meanings/nuance gravam para sempre: NADA que o cliente manda (lema,
// transliteração, tradução) entra no prompt nem no cache sem conferir
// contra o dado real servido no deploy (índice léxico /targum/lex e a
// tradução fiel já guardada no servidor). Cache versionado: meaning4 /
// nuance2 — o que foi gravado antes desta trava fica abandonado.

type LexEntry = [string, string, number, unknown, string, unknown];
const lexShardCache = new Map<string, Promise<Record<string, LexEntry> | null>>();

function loadLexShard(chunk: string): Promise<Record<string, LexEntry> | null> {
  let pending = lexShardCache.get(chunk);
  if (!pending) {
    pending = fetch(`${APP_ORIGIN}/targum/lex/${chunk}.json`)
      .then(async (res) => {
        if (res.ok) return await res.json() as Record<string, LexEntry>;
        // Shard que não existe = nenhum Strong daquela faixa existe:
        // rejeita o lema (400), não é indisponibilidade.
        if (res.status === 404) return {};
        return null;
      })
      .catch(() => null);
    pending.then((data) => { if (!data) lexShardCache.delete(chunk); });
    lexShardCache.set(chunk, pending);
  }
  return pending;
}

interface ValidatedLemma { strong: string; lemma: string; translit: string }

/**
 * Confere cada Strong no índice léxico real. Lema/transliteração devolvidos
 * são os DO SERVIDOR (o do cliente é só dica para escolher a variante com
 * sufixo, ex.: H7462 -> H7462B). Strong que não existe no léxico é rejeitado
 * e nunca chega à IA nem ao cache.
 */
async function validateLemmas(
  raw: unknown[],
): Promise<{ valid: ValidatedLemma[]; rejected: string[]; lexUnavailable: boolean; truncated: number }> {
  const requested: { strong: string; lemmaHint: string }[] = [];
  const seen = new Set<string>();
  let truncated = 0;
  for (const l of raw) {
    const o = l as { strong?: unknown; lemma?: unknown };
    const rawStrong = typeof o?.strong === "string" ? o.strong.trim().toUpperCase() : "";
    const m = rawStrong.match(/^([HG])(\d{1,5})([A-Z]?)$/);
    if (!m) continue;
    // Forma canônica do índice: número com 4 dígitos (G26 -> G0026).
    const strong = `${m[1]}${m[2].padStart(4, "0")}${m[3]}`;
    if (seen.has(strong)) continue;
    seen.add(strong);
    // Teto de 16 por chamada: o excedente é reportado (truncated),
    // nunca cortado em silêncio — o cliente pagina em lotes de 16.
    if (requested.length >= 16) { truncated++; continue; }
    requested.push({
      strong,
      lemmaHint: typeof o?.lemma === "string" ? o.lemma.slice(0, 60) : "",
    });
  }
  const chunks = new Map<string, Promise<Record<string, LexEntry> | null>>();
  for (const r of requested) {
    const num = Number(r.strong.slice(1).replace(/[A-Z]$/, ""));
    const chunk = `${r.strong[0].toLowerCase()}${String(Math.floor(num / 100)).padStart(2, "0")}`;
    if (!chunks.has(chunk)) chunks.set(chunk, loadLexShard(chunk));
  }
  const shardByChunk = new Map<string, Record<string, LexEntry> | null>();
  for (const [chunk, pending] of chunks) shardByChunk.set(chunk, await pending);

  const valid: ValidatedLemma[] = [];
  const rejected: string[] = [];
  let lexUnavailable = false;
  for (const r of requested) {
    const num = Number(r.strong.slice(1).replace(/[A-Z]$/, ""));
    const chunk = `${r.strong[0].toLowerCase()}${String(Math.floor(num / 100)).padStart(2, "0")}`;
    const shard = shardByChunk.get(chunk);
    if (!shard) {
      lexUnavailable = true;
      rejected.push(r.strong);
      continue;
    }
    let entry = shard[r.strong];
    if (!entry && !/[A-Z]$/.test(r.strong)) {
      // Strong base sem entrada própria: variantes com sufixo (H7462B...).
      const variants = Object.entries(shard)
        .filter(([k]) => new RegExp(`^${r.strong}[A-Z]$`).test(k))
        .map(([, v]) => v);
      entry = variants.find((v) => v[0] === r.lemmaHint) ??
        variants.sort((a, b) => (b[2] ?? 0) - (a[2] ?? 0))[0];
    }
    if (!entry || typeof entry[0] !== "string" || !entry[0]) {
      rejected.push(r.strong);
      continue;
    }
    valid.push({ strong: r.strong, lemma: entry[0], translit: String(entry[1] ?? "") });
  }
  return { valid, rejected, lexUnavailable, truncated };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Teto de custo das chamadas de IA desta função (cache hit não consome).
const TARGUM_BUDGET = { perDay: 400, globalPerDay: 8000 };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Método não permitido" }, 405);

  try {
    const body = await req.json().catch(() => null) as
      | { book?: unknown; chapter?: unknown; verses?: unknown; mode?: unknown; verse?: unknown; translation?: unknown; lemmas?: unknown }
      | null;
    const bookAbbrev = typeof body?.book === "string" ? body.book.trim() : "";
    const chapter = Number(body?.chapter);
    const meta = BOOKS[bookAbbrev];
    if (!meta || !Number.isInteger(chapter) || chapter < 1 || chapter > 150) {
      return jsonResponse({ error: "Livro ou capítulo inválido" }, 400);
    }
    let requested: number[] | null = null;
    if (Array.isArray(body?.verses)) {
      requested = [...new Set(body.verses.map(Number))]
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 200)
        .sort((a, b) => a - b);
      if (requested.length === 0 || requested.length > 20) {
        return jsonResponse({ error: "Lote deve ter de 1 a 20 versículos" }, 400);
      }
    }

    // Rate limit generoso: capítulo longo são ~12 lotes seguidos.
    const userId = await getRequestUserId(req);
    const identifier = getClientIdentifier(req, userId);
    const admin = createAdminClient();
    const rl = await checkRateLimit(admin, identifier, "targum-chapter", 60, 60);
    if (!rl.allowed) return rateLimitResponse(rl, corsHeaders);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Significados curtos em português dos lemas da família/raiz
    // (pedido do Rômulo, 26/12): gerados por IA ancorados no lema +
    // transliteração + Strong DO ÍNDICE LÉXICO REAL (o que o cliente
    // manda é conferido e descartado), cache permanente versionado em
    // admin_settings (targum_meaning4:<Strong>). Nenhuma glosa de
    // dicionário de terceiros é usada.
    if (body?.mode === "meanings") {
      const raw = Array.isArray(body?.lemmas) ? body.lemmas : [];
      const { valid: lemmas, rejected, lexUnavailable, truncated } = await validateLemmas(raw);
      if (lemmas.length === 0) {
        return jsonResponse(
          lexUnavailable
            ? { error: "Índice léxico indisponível agora", kind: "lex_unavailable", rejected }
            : { error: "Lemas inválidos", rejected },
          lexUnavailable ? 502 : 400,
        );
      }
      const meanings: Record<string, string> = {};
      // Homógrafos conhecidos: a IA confunde pela grafia mesmo com o
      // Strong no prompt (H7462 רָעָה "pastorear" saiu "mal" em
      // 26/12). Trava determinística por Strong exato, antes do
      // cache e da IA.
      const HOMOGRAPH_OVERRIDES: Record<string, string> = {
        H7462: "pastorear, apascentar, cuidar do rebanho",
        H7451: "mal, mau, perverso",
      };
      for (const l of lemmas) {
        // Strong com sufixo casa com o override da base (H7462B ->
        // H7462 pastorear; H7451C -> H7451 mal): sem isso a trava de
        // homógrafo nunca alcançava a palavra real do texto.
        const base = l.strong.replace(/^([HG]\d+)[A-Z]$/, "$1");
        const override = HOMOGRAPH_OVERRIDES[l.strong] ?? HOMOGRAPH_OVERRIDES[base];
        if (override) meanings[l.strong] = override;
      }
      const { data: savedRows } = await supabase
        .from("admin_settings")
        .select("key, value")
        .in("key", lemmas.map((l) => `targum_meaning4:${l.strong}`));
      for (const row of savedRows ?? []) {
        const m = (row.value as { meaning?: unknown })?.meaning;
        if (typeof m === "string" && m.trim()) {
          const k = row.key.replace("targum_meaning4:", "");
          if (!meanings[k]) meanings[k] = m.trim();
        }
      }
      const missing = lemmas.filter((l) => !meanings[l.strong]);
      if (missing.length > 0) {
        const budgetBlock = await checkAiBudget(
          admin, identifier, "targum-chapter", TARGUM_BUDGET, corsHeaders,
        );
        if (budgetBlock) return budgetBlock;
        const response = await aiChatFetch({
          model: "google/gemini-3-flash-preview",
          messages: [
            {
              role: "system",
              content:
                "Você é um lexicógrafo bíblico (hebraico, aramaico e grego koiné). " +
                "Para cada lema recebido (forma de dicionário no original, transliteração e número de Strong), " +
                "dê o SIGNIFICADO CURTO em português brasileiro: 2 a 6 palavras, os sentidos principais separados por vírgula " +
                "(ex.: 'guardar, vigiar, preservar'). Se for nome próprio, responda 'nome próprio' seguido de quem/o quê é, curto. " +
                "ATENÇÃO a homógrafos: a mesma grafia pode ser palavras diferentes — desambigue pelo número de Strong exato e pela transliteração. Âncoras: H7462 רָעָה é o VERBO pastorear/apascentar (nunca mal); H7451 רַע é mal/mau; Confira cada Strong antes de responder. " +
                "Sem explicação longa, sem inglês, sem transliteração repetida. " +
                'Retorne APENAS JSON válido: {"meanings":{"H1234":"...","G5678":"..."}} com TODOS os Strong pedidos.',
            },
            {
              role: "user",
              content: missing
                .map((l) => `${l.strong}: ${l.lemma} (${l.translit})`)
                .join("\n"),
            },
          ],
          temperature: 0.1,
          reasoning_effort: "low",
          response_format: { type: "json_object" },
          max_tokens: 900,
        });
        if (response.ok) {
          const data = await response.json().catch(() => null) as {
            choices?: { message?: { content?: string } }[];
          } | null;
          const content = data?.choices?.[0]?.message?.content ?? "";
          let parsed: { meanings?: Record<string, unknown> } = {};
          try {
            parsed = JSON.parse(content.replace(/```(?:json)?/gi, "").trim());
          } catch {
            const start = content.indexOf("{");
            const end = content.lastIndexOf("}");
            if (start >= 0 && end > start) {
              try { parsed = JSON.parse(content.slice(start, end + 1)); } catch { /* segue */ }
            }
          }
          const fresh = missing
            .map((l) => ({
              strong: l.strong,
              lemma: l.lemma,
              meaning: typeof parsed.meanings?.[l.strong] === "string"
                ? (parsed.meanings[l.strong] as string).trim().slice(0, 120)
                : "",
            }))
            .filter((f) => f.meaning);
          for (const f of fresh) meanings[f.strong] = f.meaning;
          if (fresh.length > 0) {
            await supabase.from("admin_settings").upsert(
              fresh.map((f) => ({
                key: `targum_meaning4:${f.strong}`,
                value: {
                  meaning: f.meaning,
                  lemma: f.lemma,
                  version: 4,
                  updated_at: new Date().toISOString(),
                },
              })),
              { onConflict: "key" },
            );
          }
        } else {
          await response.text().catch(() => "");
        }
      }
      return jsonResponse({ meanings, cached: missing.length === 0, rejected, truncated });
    }

    // Nuance da tradução (camada 5): IA só quando a pessoa toca no
    // selo, resultado em cache permanente por versículo. Só afirma
    // nuance quando há sentido alternativo real no original.
    if (body?.mode === "nuance") {
      const verseNumber = Number(body?.verse);
      if (!Number.isInteger(verseNumber) || verseNumber < 1 || verseNumber > 200) {
        return jsonResponse({ error: "Versículo inválido" }, 400);
      }
      // Anti-envenenamento: a tradução que entra no prompt é a NOSSA,
      // guardada no servidor — a que o cliente manda é ignorada por
      // completo. Sem tradução fiel no cache (ex.: tela mostrando a KJA
      // de apoio), não há nuance para analisar nem gravar.
      const { cache: translationCache } = await readCache(supabase, meta.code, chapter);
      const translation = translationCache.get(verseNumber)?.translation ?? "";
      if (!translation) {
        return jsonResponse(
          { error: "Tradução fiel ainda não gerada para este versículo", kind: "translation_not_cached" },
          409,
        );
      }
      const translationHash = await sha256Hex(translation);
      const nuanceKey = `targum_nuance2:${meta.code}:${chapter}:${verseNumber}`;
      const { data: saved } = await supabase
        .from("admin_settings")
        .select("value")
        .eq("key", nuanceKey)
        .maybeSingle();
      const savedValue = saved?.value as
        | { hasNuance?: boolean; title?: string; explanation?: string; translation_hash?: string }
        | undefined;
      if (
        savedValue && typeof savedValue.hasNuance === "boolean" &&
        savedValue.translation_hash === translationHash
      ) {
        const { translation_hash: _hash, ...publicSaved } = savedValue;
        return jsonResponse({ ...publicSaved, cached: true });
      }
      const dataRes = await fetch(
        `${APP_ORIGIN}/targum/${meta.code.toLowerCase()}/${chapter}.json`,
      );
      if (!dataRes.ok) {
        return jsonResponse({ error: "Texto original indisponível", kind: "data_unavailable" }, 502);
      }
      const bookData = await dataRes.json() as { name: string; verses: VerseData[] };
      const verseData = bookData.verses.find((v) => v.v === verseNumber);
      if (!verseData) {
        return jsonResponse({ error: "Versículo não está no texto original" }, 404);
      }
      const budgetBlock = await checkAiBudget(
        admin, identifier, "targum-chapter", TARGUM_BUDGET, corsHeaders,
      );
      if (budgetBlock) return budgetBlock;
      const response = await aiChatFetch({
        model: "google/gemini-3-flash-preview",
        messages: [
          {
            role: "system",
            content:
              "Você é um exegeta e linguista bíblico (hebraico, aramaico e grego koiné, NT lido com mentalidade hebraica). " +
              "Receberá UM versículo no original, palavra a palavra, e a nossa tradução fiel em português. " +
              "Diga se há NUANCE real: palavra ou construção com outro sentido provável que a tradução precisou escolher, " +
              "tempo verbal/aspecto que muda a leitura, ordem das palavras com destaque, ou idiomática hebraica por trás do grego. " +
              "Se não houver nuance real, hasNuance=false — nunca invente nuance. " +
              "Se houver, explique em português simples (3 a 5 frases): qual palavra, o sentido escolhido, a alternativa e o que muda. " +
              'Retorne APENAS JSON válido: {"hasNuance":true,"title":"título curto","explanation":"..."} ' +
              'ou {"hasNuance":false,"title":"","explanation":""}',
          },
          {
            role: "user",
            content:
              `${bookData.name} ${chapter}:${verseNumber}\n` +
              `${versePromptLine(verseData)}\n` +
              `Nossa tradução fiel: ${translation}`,
          },
        ],
        temperature: 0.2,
        reasoning_effort: "low",
        response_format: { type: "json_object" },
        max_tokens: 1200,
      });
      if (!response.ok) {
        await response.text().catch(() => "");
        return jsonResponse({ error: "IA indisponível agora", kind: "provider" }, 502);
      }
      const data = await response.json().catch(() => null) as {
        choices?: { message?: { content?: string } }[];
      } | null;
      const content = data?.choices?.[0]?.message?.content ?? "";
      let parsed: { hasNuance?: unknown; title?: unknown; explanation?: unknown } = {};
      try {
        parsed = JSON.parse(content.replace(/```(?:json)?/gi, "").trim());
      } catch {
        const start = content.indexOf("{");
        const end = content.lastIndexOf("}");
        if (start >= 0 && end > start) {
          try { parsed = JSON.parse(content.slice(start, end + 1)); } catch { /* segue vazio */ }
        }
      }
      if (typeof parsed.hasNuance !== "boolean") {
        return jsonResponse({ error: "Resposta incompleta da IA", kind: "provider" }, 502);
      }
      const result = {
        hasNuance: parsed.hasNuance,
        title: typeof parsed.title === "string" ? parsed.title.slice(0, 120) : "",
        explanation: typeof parsed.explanation === "string"
          ? parsed.explanation.slice(0, 1500)
          : "",
      };
      await supabase.from("admin_settings").upsert(
        {
          key: nuanceKey,
          value: {
            ...result,
            version: 2,
            translation_hash: translationHash,
            updated_at: new Date().toISOString(),
          },
        },
        { onConflict: "key" },
      );
      return jsonResponse({
        ...result,
        cached: false,
        provider: response.headers.get("x-atis-ai-provider"),
        model: response.headers.get("x-atis-ai-model"),
      });
    }

    const { cache, source } = await readCache(supabase, meta.code, chapter);

    // Sem lista de versículos: devolve o capítulo inteiro do cache, se
    // houver; senão o app pede em lotes (ele conhece os versículos do
    // JSON estático).
    if (!requested) {
      const verses = [...cache.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([v, entry]) => ({ v, translation: entry.translation }));
      return jsonResponse({
        book: bookAbbrev,
        code: meta.code,
        chapter,
        verses,
        cached: verses.length > 0,
        cache_source: source,
      });
    }

    const missing = requested.filter((n) => !cache.has(n));
    if (missing.length === 0) {
      return jsonResponse({
        book: bookAbbrev,
        code: meta.code,
        chapter,
        verses: requested.map((v) => ({
          v,
          translation: cache.get(v)!.translation,
        })),
        cached: true,
        cache_source: source,
        model: cache.get(requested[0])?.model ?? null,
      });
    }

    // Palavras do dado conferido, servidas no deploy do app.
    const dataRes = await fetch(
      `${APP_ORIGIN}/targum/${meta.code.toLowerCase()}/${chapter}.json`,
    );
    if (dataRes.status === 404) {
      return jsonResponse({ error: "Capítulo não encontrado no texto original" }, 404);
    }
    if (!dataRes.ok) {
      return jsonResponse(
        { error: "Texto original indisponível no momento", kind: "data_unavailable" },
        502,
      );
    }
    const bookData = await dataRes.json() as {
      name: string;
      lang: string;
      c: number;
      verses: VerseData[];
    };
    const chapterData = bookData;
    const byNumber = new Map(chapterData.verses.map((v) => [v.v, v]));
    const toTranslate = missing
      .map((n) => byNumber.get(n))
      .filter((v): v is VerseData => !!v);
    const notInOriginal = missing.filter((n) => !byNumber.has(n));
    if (toTranslate.length === 0) {
      return jsonResponse({
        book: bookAbbrev,
        code: meta.code,
        chapter,
        verses: requested
          .filter((v) => cache.has(v))
          .map((v) => ({ v, translation: cache.get(v)!.translation })),
        missing_in_original: notInOriginal,
        cached: true,
        cache_source: source,
      });
    }

    const budgetBlock = await checkAiBudget(
      admin, identifier, "targum-chapter", TARGUM_BUDGET, corsHeaders,
    );
    if (budgetBlock) return budgetBlock;

    const langLabel = meta.testament === "NT"
      ? "grego koiné"
      : "hebraico (com trechos em aramaico marcados)";

    // Lotes adaptativos: versículo longo de narrativa (ex.: Gênesis 3)
    // num lote de 15 estourava o teto de tokens com o raciocínio do
    // modelo (finish_reason=length em toda a cadeia Groq→xAI→Gemini) e
    // a tradução falhava inteira. Agora cada chamada à IA leva no
    // máximo ~70 palavras do original / 6 versículos, raciocínio baixo
    // (tradução ancorada não precisa pensar muito) e, se um lote
    // falhar, ele é partido ao meio e tentado de novo.
    const chunks: VerseData[][] = [];
    let current: VerseData[] = [];
    let currentWords = 0;
    for (const verse of toTranslate) {
      const words = verse.w.length;
      if (current.length > 0 && (current.length >= 6 || currentWords + words > 70)) {
        chunks.push(current);
        current = [];
        currentWords = 0;
      }
      current.push(verse);
      currentWords += words;
    }
    if (current.length > 0) chunks.push(current);

    let fresh = new Map<number, string>();
    let provider = "";
    let model = "";
    let usage: unknown = null;
    let lastStatus = 0;
    let diagnostic: string | null = null;

    const translateChunk = async (chunk: VerseData[], depth: number): Promise<void> => {
      const pending = chunk.filter((v) => !fresh.has(v.v));
      if (pending.length === 0) return;
      const userContent =
        `Livro: ${bookData.name} (${meta.code}), capítulo ${chapter}. Idioma original: ${langLabel}.\n` +
        `Traduza os versículos abaixo, palavra a palavra:\n\n` +
        pending.map(versePromptLine).join("\n");
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await aiChatFetch({
          model: "google/gemini-3-flash-preview",
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userContent },
          ],
          temperature: 0.2,
          reasoning_effort: "low",
          response_format: { type: "json_object" },
          max_tokens: 4000,
        });
        lastStatus = response.status;
        diagnostic = response.headers.get("x-atis-ai-diagnostic");
        if (!response.ok) {
          await response.text().catch(() => "");
          break;
        }
        provider = response.headers.get("x-atis-ai-provider") ?? provider;
        model = response.headers.get("x-atis-ai-model") ?? model;
        const data = await response.json().catch(() => null) as {
          choices?: { message?: { content?: string } }[];
          usage?: unknown;
        } | null;
        usage = data?.usage ?? usage;
        const parsed = parseTranslations(data?.choices?.[0]?.message?.content ?? "");
        for (const verse of pending) {
          const t = parsed.get(verse.v);
          if (t) fresh.set(verse.v, t);
        }
        if (pending.every((v) => fresh.has(v.v))) return;
      }
      // Lote falhou ou veio incompleto: parte ao meio e tenta de novo.
      if (depth < 2 && pending.length > 1) {
        const mid = Math.ceil(pending.length / 2);
        await translateChunk(pending.slice(0, mid), depth + 1);
        await translateChunk(pending.slice(mid), depth + 1);
      }
    };

    for (const chunk of chunks) {
      await translateChunk(chunk, 0);
    }

    const stillMissing = toTranslate.filter((v) => !fresh.has(v.v)).map((v) => v.v);
    if (fresh.size === 0 && cache.size === 0) {
      console.error("[targum-chapter] IA sem tradução válida", lastStatus, diagnostic);
      return jsonResponse(
        {
          error: "A IA está indisponível no momento. Tente de novo daqui a pouco.",
          kind: lastStatus === 429 ? "rate_limited" : "provider_unavailable",
          diagnostic,
          provider_status: lastStatus || null,
          missing: stillMissing,
        },
        lastStatus === 429 ? 429 : 502,
      );
    }

    const freshRows = [...fresh.entries()].map(([v, translation]) => ({
      v,
      translation,
    }));
    const cacheSource = await writeCache(
      supabase,
      meta.code,
      chapter,
      freshRows,
      model,
      provider,
      cache,
    );
    for (const row of freshRows) {
      cache.set(row.v, { translation: row.translation, model });
    }

    return jsonResponse({
      book: bookAbbrev,
      code: meta.code,
      chapter,
      verses: requested
        .filter((v) => cache.has(v))
        .map((v) => ({ v, translation: cache.get(v)!.translation })),
      missing_in_original: notInOriginal,
      missing: stillMissing,
      cached: false,
      cache_source: cacheSource,
      provider,
      model,
      usage,
    });
  } catch (e) {
    console.error("[targum-chapter] erro:", e);
    return jsonResponse(
      { error: e instanceof Error ? e.message : "Erro inesperado" },
      500,
    );
  }
});
