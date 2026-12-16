// Preview próprio de compartilhamento (fatia 4 do mapa de navegação/previews).
//
// Uma função só, autocontida, estendendo o padrão que já funciona em
// /v/ (função `s`) e /c/ (função `cs`): crawler (WhatsApp/Facebook/
// Telegram/...) recebe HTML mínimo com Open Graph próprio; humano recebe
// o shell do SPA na MESMA URL (sem redirect: a URL de destino do humano
// é a própria URL compartilhada, então redirecionar criaria loop —
// servir o index.html mantém a URL limpa e o app abre no conteúdo).
//
// Rotas (via rewrites do vercel.json, antes do catch-all):
//   /e/<slug>              -> preview/e/<slug>            estudo da Biblioteca
//   /harpa/<número>        -> preview/harpa/<número>      hino da Harpa Cristã
//   /canticos/<número>     -> preview/canticos/<número>   cântico
//   /biblia?book=&chapter= -> preview/biblia?book=&chapter=[&verse=|&verses=]
//   seções (fatia 7)       -> preview/secao/<chave>      Início, Harpa,
//     Cânticos, Planos, Explorar, Perfil, Batismo, Manual, certificado
//   /estudos/revistas[?pasta=] -> preview/biblioteca     Biblioteca/pasta
//   /certificado/<código>  -> preview/certificado        sem dado pessoal
// Imagens geradas (1200x630, mesmo padrão satori/resvg da função `og`):
//   preview/img/harpa/<número>.png
//   preview/img/canticos/<número>.png
//   preview/img/capitulo/<apiAbbrev>-<capítulo>.png[?verse=<n>]
//   preview/img/estudo/<slug>.jpg  arte do estudo em paisagem leve
//   preview/img/secao/<chave>.png  cartão fixo da seção (1200x630)
//   preview/img/pasta/<pasta>.png  cartão da pasta da Biblioteca
// Estudo NÃO usa a arte crua (retrato 1280x1920, 255-791 KB: o WhatsApp
// ignora o preview). A função serve a arte transformada pelo Storage
// (cover 1200x630, JPEG ~80-140 KB); sem arte/transformação, cartão
// gerado só com o título.
//
// Deploy: dashboard Supabase -> Edge Functions -> criar função "preview",
// colar este arquivo inteiro, verify_jwt DESLIGADO (igual s/cs/og).
// A função precisa estar no ar ANTES do push do vercel.json.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import satori, { init as initSatori } from "https://esm.sh/satori@0.10.14/wasm";
import initYoga from "https://esm.sh/yoga-wasm-web@0.3.3";
import { Resvg, initWasm } from "https://esm.sh/@resvg/resvg-wasm@2.6.2";

const APP_ORIGIN =
  Deno.env.get("APP_PUBLIC_ORIGIN") ?? "https://biblia.atalaias.online";
const FUNC_ORIGIN = `${Deno.env.get("SUPABASE_URL")}/functions/v1`;
const GENERIC_IMAGE = `${APP_ORIGIN}/og-image-wa.jpg`;
const GENERIC_TITLE = "A Bíblia do Atalaia — Leia, Medite e Compartilhe";
const GENERIC_DESCRIPTION =
  "Leia a Bíblia online e offline, siga planos de leitura, destaque versículos e compartilhe a Palavra de Deus. Baixe grátis!";

// === PURE-BEGIN (lógica pura, testada em node fora do Deno) ===

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Mesma lista de user-agent das funções s/cs (não divergir sem atualizar lá).
export function isBotUA(ua: string): boolean {
  return /bot|crawler|spider|facebookexternalhit|whatsapp|telegram|slackbot|discordbot|twitterbot|linkedinbot|embedly|pinterest|redditbot|applebot|googlebot|bingbot|duckduckbot|preview|snapchat|vkshare|w3c_validator|quora link preview/i.test(
    ua,
  );
}

export function cleanText(s: string): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

export function truncate(s: string, max: number): string {
  const t = cleanText(s);
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

const SMALL_WORDS = new Set([
  "de", "da", "do", "das", "dos", "e", "a", "o", "as", "os", "em", "no",
  "na", "nos", "nas", "ao", "à", "aos", "às", "um", "uma", "que", "com",
  "por", "para", "se", "meu", "minha", "já", "seu", "sua", "te", "ti", "lhe",
]);

/** "CHUVAS DE GRAÇA" -> "Chuvas de Graça"; título já misto fica como está. */
export function titleCase(s: string): string {
  const t = cleanText(s);
  if (!t || t !== t.toUpperCase()) return t;
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) =>
      i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1),
    )
    .join(" ");
}

/** "1,3-5" -> [1,3,4,5] (trechos inválidos ignorados, teto de segurança). */
export function parseVersesParam(verses: string | undefined): number[] {
  if (!verses) return [];
  const out = new Set<number>();
  for (const part of verses.split(",")) {
    const bits = part.split("-").map((n) => Number(n.trim()));
    const start = bits[0];
    if (!Number.isInteger(start) || start < 1) continue;
    if (Number.isInteger(bits[1]) && bits[1] < start) continue;
    const end = Math.min(Number.isInteger(bits[1]) ? bits[1] : start, start + 200);
    for (let i = start; i <= end; i++) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

export function formatVerseRanges(verses: number[]): string {
  if (!verses.length) return "";
  const sorted = [...new Set(verses)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur !== prev + 1) {
      parts.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
    }
    prev = cur;
  }
  return parts.join(",");
}

export interface PreviewData {
  /** Título da aba/<title>. */
  title: string;
  /** og:title (pode ser mais curto que o title). */
  ogTitle: string;
  description: string;
  /** URL canônica compartilhada (a que a pessoa colou). */
  url: string;
  image: string;
  imageWidth?: number;
  imageHeight?: number;
  imageType?: string;
  /** Rótulo pequeno no topo da página do crawler (ex.: "Harpa Cristã"). */
  kicker: string;
  /** Linha de apoio no corpo (ex.: categoria/tema). */
  sub?: string;
  /** false = conteúdo não existe: 404 com OG genérico digno. */
  found: boolean;
}

export function buildOgHtml(p: PreviewData): string {
  const dims =
    p.imageWidth && p.imageHeight
      ? `\n<meta property="og:image:width" content="${p.imageWidth}" />\n<meta property="og:image:height" content="${p.imageHeight}" />`
      : "";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(p.title)}</title>
<meta name="description" content="${escapeHtml(p.description)}" />
<link rel="canonical" href="${escapeHtml(p.url)}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="Bíblia do Atalaia" />
<meta property="og:locale" content="pt_BR" />
<meta property="og:title" content="${escapeHtml(p.ogTitle)}" />
<meta property="og:description" content="${escapeHtml(p.description)}" />
<meta property="og:url" content="${escapeHtml(p.url)}" />
<meta property="og:image" content="${escapeHtml(p.image)}" />${p.imageType ? `\n<meta property="og:image:type" content="${escapeHtml(p.imageType)}" />` : ""}${dims}
<meta property="og:image:alt" content="${escapeHtml(p.ogTitle)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(p.ogTitle)}" />
<meta name="twitter:description" content="${escapeHtml(p.description)}" />
<meta name="twitter:image" content="${escapeHtml(p.image)}" />
<style>
  html,body{margin:0;background:#0b0b10;color:#e8e6f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
  .wrap{max-width:640px;margin:0 auto;padding:32px 20px;text-align:center;}
  .ref{font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:#a29bcf;margin-bottom:8px;}
  h1{font-size:22px;margin:0 0 12px;font-weight:600;}
  p{color:#ded9f2;line-height:1.55;}
  a{display:inline-block;background:#6d5efc;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600;margin-top:20px;}
</style>
</head>
<body>
<div class="wrap">
  <div class="ref">${escapeHtml(p.kicker)}</div>
  <h1>${escapeHtml(p.ogTitle)}</h1>
  ${p.sub ? `<p>${escapeHtml(p.sub)}</p>` : ""}
  <p>${escapeHtml(p.description)}</p>
  <a href="${escapeHtml(p.url)}">Abrir no app</a>
</div>
</body>
</html>`;
}

/** Primeira estrofe (ou refrão, se não houver estrofe) como trecho. */
export function firstStropheText(
  secoes: Array<{ tipo?: string; linhas?: string[] }> | undefined,
): string {
  const list = secoes ?? [];
  const pick =
    list.find((s) => s.tipo === "estrofe" && (s.linhas ?? []).length) ??
    list.find((s) => (s.linhas ?? []).length);
  if (!pick) return "";
  return cleanText(
    (pick.linhas ?? []).map((l) => l.replace(/^\s*[-–—]+\s*/, "")).join(" "),
  );
}

/** Primeiro bloco da letra do cântico como trecho. */
export function firstBlockText(
  blocos: Array<{ linhas?: string[] }> | undefined,
): string {
  const pick = (blocos ?? []).find((b) => (b.linhas ?? []).length);
  return pick ? cleanText((pick.linhas ?? []).join(" ")) : "";
}

/** Arte do estudo (Storage) -> versão paisagem leve p/ preview.
 *  .../storage/v1/object/public/<bucket>/<arquivo> vira
 *  .../storage/v1/render/image/public/<bucket>/<arquivo>?width=1200&height=630&resize=cover&quality=75
 *  URL fora desse padrão retorna null (cai no cartão gerado). */
export function estudoArteTransformUrl(imageUrl: string): string | null {
  const marker = "/storage/v1/object/public/";
  const at = imageUrl.indexOf(marker);
  if (at < 0) return null;
  const base = imageUrl.slice(0, at) + "/storage/v1/render/image/public/" +
    imageUrl.slice(at + marker.length).split("?")[0];
  return `${base}?width=1200&height=630&resize=cover&quality=75`;
}


export interface SectionDef {
  path: string;
  title: string;
  description: string;
  kicker: string;
  headline: string;
  snippet: string;
}

/** Seções fixas do app (fatia 7): preview próprio por seção/cantinho. */
export const SECTIONS: Record<string, SectionDef> = {
  inicio: {
    path: "/",
    title: "Bíblia do Atalaia — Leia, Medite e Compartilhe",
    description:
      "Versículo do dia, oração, destaques e a Palavra de Deus todos os dias na Bíblia do Atalaia.",
    kicker: "Ministério Atalaias de Betel",
    headline: "A Bíblia do Atalaia",
    snippet: "Leia, medite e compartilhe a Palavra de Deus todos os dias.",
  },
  comunidade: {
    path: "/?tab=comunidade",
    title: "Comunidade — Bíblia do Atalaia",
    description:
      "Veja o que a comunidade está lendo e compartilhando na Bíblia do Atalaia.",
    kicker: "Bíblia do Atalaia",
    headline: "Comunidade",
    snippet: "A Palavra compartilhada entre irmãos, todos os dias.",
  },
  biblia: {
    path: "/biblia",
    title: "Bíblia — Bíblia do Atalaia",
    description:
      "Leia a Bíblia online e offline, livro, capítulo e versículo, na Bíblia do Atalaia.",
    kicker: "Bíblia do Atalaia",
    headline: "Leia a Bíblia",
    snippet: "Livro, capítulo e versículo — online e offline, grátis.",
  },
  harpa: {
    path: "/harpa",
    title: "Harpa Cristã — Bíblia do Atalaia",
    description:
      "Todos os hinos da Harpa Cristã com letra, busca, temas e seleção para o culto.",
    kicker: "Harpa Cristã",
    headline: "Harpa Cristã",
    snippet: "Cante os hinos que marcaram gerações, com a letra na tela.",
  },
  canticos: {
    path: "/canticos",
    title: "Cânticos — Bíblia do Atalaia",
    description:
      "Cânticos de louvor com a letra completa para cantar e compartilhar.",
    kicker: "Cânticos",
    headline: "Cânticos de Louvor",
    snippet: "Letras completas para adorar onde você estiver.",
  },
  biblioteca: {
    path: "/estudos/revistas",
    title: "Biblioteca de Estudos — Bíblia do Atalaia",
    description:
      "Estudos bíblicos completos do Ministério Atalaias de Betel: contexto, versículo por versículo e aplicação para hoje, com PDF e áudio.",
    kicker: "Biblioteca de Estudos",
    headline: "Biblioteca de Estudos",
    snippet: "Acervo do Ministério Atalaias de Betel, com PDF e áudio.",
  },
  planos: {
    path: "/planos",
    title: "Planos de Leitura — Bíblia do Atalaia",
    description:
      "Planos de leitura da Bíblia dia a dia, com progresso salvo no seu aparelho.",
    kicker: "Planos de Leitura",
    headline: "Planos de Leitura",
    snippet: "Um dia de cada vez, sem perder o fio da leitura.",
  },
  descubra: {
    path: "/descubra",
    title: "Explorar — Bíblia do Atalaia",
    description:
      "Explore estudos, personagens bíblicos e conteúdos para crescer na Palavra.",
    kicker: "Explorar",
    headline: "Explorar",
    snippet: "Estudos, personagens e tesouros da Palavra para descobrir.",
  },
  perfil: {
    path: "/perfil",
    title: "Meu Perfil — Bíblia do Atalaia",
    description:
      "Seus versículos salvos, histórico de leitura e configurações na Bíblia do Atalaia.",
    kicker: "Bíblia do Atalaia",
    headline: "Meu Perfil",
    snippet: "Salvos, histórico e configurações do seu app.",
  },
  batismo: {
    path: "/batismo",
    title: "Curso de Batismo — Ministério Atalaias de Betel",
    description:
      "Curso de preparação para o batismo do Ministério Atalaias de Betel: lições, exercícios e certificado.",
    kicker: "Ministério Atalaias de Betel",
    headline: "Curso de Batismo",
    snippet: "Preparação passo a passo para o batismo nas águas.",
  },
  manual: {
    path: "/manual",
    title: "Manual do App — Bíblia do Atalaia",
    description:
      "Como usar a Bíblia do Atalaia: leitura, Harpa, estudos, planos e compartilhamento.",
    kicker: "Bíblia do Atalaia",
    headline: "Manual do App",
    snippet: "Tudo o que o app faz, explicado de forma simples.",
  },
  certificado: {
    path: "/validar-certificado",
    title: "Certificado — Ministério Atalaias de Betel",
    description:
      "Certificado do Ministério Atalaias de Betel. Valide a autenticidade pelo código no app Bíblia do Atalaia.",
    kicker: "Ministério Atalaias de Betel",
    headline: "Certificado",
    snippet: "Ministério Atalaias de Betel · Bíblia do Atalaia",
  },
  privacidade: {
    path: "/privacidade",
    title: "Privacidade — Bíblia do Atalaia",
    description: "Política de privacidade do app Bíblia do Atalaia.",
    kicker: "Bíblia do Atalaia",
    headline: "Privacidade",
    snippet: "Como seus dados são tratados no app.",
  },
  termos: {
    path: "/termos",
    title: "Termos de Uso — Bíblia do Atalaia",
    description: "Termos de uso do app Bíblia do Atalaia.",
    kicker: "Bíblia do Atalaia",
    headline: "Termos de Uso",
    snippet: "As regras de uso do app Bíblia do Atalaia.",
  },
};

/** Variantes do Perfil (?secao=) com título próprio. */
export const PERFIL_SECOES: Record<string, string> = {
  saved: "Versículos Salvos",
  history: "Histórico de Leitura",
  "verse-history": "Histórico de Versículos",
  settings: "Configurações",
  auth: "Entrar — Bíblia do Atalaia",
};

/** Nome exibido da pasta: último trecho do caminho da categoria. */
export function pastaDisplayName(pasta: string): string {
  const parts = cleanText(pasta).split("/").map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "Biblioteca de Estudos";
}

export function estudosCountText(n: number): string {
  return n === 1 ? "1 estudo" : `${n} estudos`;
}

// === PURE-END ===

// Livros (nome/abreviatura de exibição/apiAbbrev/abreviatura no JSON da
// versão/nº de capítulos) — espelho de src/data/bible.ts + bibleApi.ts.
const BOOKS: Array<{
  name: string;
  abbrev: string;
  api: string;
  json: string;
  chapters: number;
}> = [
  {"name": "Gênesis", "abbrev": "Gn", "api": "gn", "json": "gn", "chapters": 50},
  {"name": "Êxodo", "abbrev": "Êx", "api": "ex", "json": "êx", "chapters": 40},
  {"name": "Levítico", "abbrev": "Lv", "api": "lv", "json": "lv", "chapters": 27},
  {"name": "Números", "abbrev": "Nm", "api": "nm", "json": "nm", "chapters": 36},
  {"name": "Deuteronômio", "abbrev": "Dt", "api": "dt", "json": "dt", "chapters": 34},
  {"name": "Josué", "abbrev": "Js", "api": "js", "json": "js", "chapters": 24},
  {"name": "Juízes", "abbrev": "Jz", "api": "jz", "json": "jz", "chapters": 21},
  {"name": "Rute", "abbrev": "Rt", "api": "rt", "json": "rt", "chapters": 4},
  {"name": "1 Samuel", "abbrev": "1Sm", "api": "1sm", "json": "1sm", "chapters": 31},
  {"name": "2 Samuel", "abbrev": "2Sm", "api": "2sm", "json": "2sm", "chapters": 24},
  {"name": "1 Reis", "abbrev": "1Rs", "api": "1rs", "json": "1rs", "chapters": 22},
  {"name": "2 Reis", "abbrev": "2Rs", "api": "2rs", "json": "2rs", "chapters": 25},
  {"name": "1 Crônicas", "abbrev": "1Cr", "api": "1cr", "json": "1cr", "chapters": 29},
  {"name": "2 Crônicas", "abbrev": "2Cr", "api": "2cr", "json": "2cr", "chapters": 36},
  {"name": "Esdras", "abbrev": "Ed", "api": "ed", "json": "ed", "chapters": 10},
  {"name": "Neemias", "abbrev": "Ne", "api": "ne", "json": "ne", "chapters": 13},
  {"name": "Ester", "abbrev": "Et", "api": "et", "json": "et", "chapters": 10},
  {"name": "Jó", "abbrev": "Jó", "api": "job", "json": "jó", "chapters": 42},
  {"name": "Salmos", "abbrev": "Sl", "api": "sl", "json": "sl", "chapters": 150},
  {"name": "Provérbios", "abbrev": "Pv", "api": "pv", "json": "pv", "chapters": 31},
  {"name": "Eclesiastes", "abbrev": "Ec", "api": "ec", "json": "ec", "chapters": 12},
  {"name": "Cantares", "abbrev": "Ct", "api": "ct", "json": "ct", "chapters": 8},
  {"name": "Isaías", "abbrev": "Is", "api": "is", "json": "is", "chapters": 66},
  {"name": "Jeremias", "abbrev": "Jr", "api": "jr", "json": "jr", "chapters": 52},
  {"name": "Lamentações", "abbrev": "Lm", "api": "lm", "json": "lm", "chapters": 5},
  {"name": "Ezequiel", "abbrev": "Ez", "api": "ez", "json": "ez", "chapters": 48},
  {"name": "Daniel", "abbrev": "Dn", "api": "dn", "json": "dn", "chapters": 12},
  {"name": "Oséias", "abbrev": "Os", "api": "os", "json": "os", "chapters": 14},
  {"name": "Joel", "abbrev": "Jl", "api": "jl", "json": "jl", "chapters": 3},
  {"name": "Amós", "abbrev": "Am", "api": "am", "json": "am", "chapters": 9},
  {"name": "Obadias", "abbrev": "Ob", "api": "ob", "json": "ob", "chapters": 1},
  {"name": "Jonas", "abbrev": "Jn", "api": "jn", "json": "jn", "chapters": 4},
  {"name": "Miquéias", "abbrev": "Mq", "api": "mq", "json": "mq", "chapters": 7},
  {"name": "Naum", "abbrev": "Na", "api": "na", "json": "na", "chapters": 3},
  {"name": "Habacuque", "abbrev": "Hc", "api": "hc", "json": "hc", "chapters": 3},
  {"name": "Sofonias", "abbrev": "Sf", "api": "sf", "json": "sf", "chapters": 3},
  {"name": "Ageu", "abbrev": "Ag", "api": "ag", "json": "ag", "chapters": 2},
  {"name": "Zacarias", "abbrev": "Zc", "api": "zc", "json": "zc", "chapters": 14},
  {"name": "Malaquias", "abbrev": "Ml", "api": "ml", "json": "ml", "chapters": 4},
  {"name": "Mateus", "abbrev": "Mt", "api": "mt", "json": "mt", "chapters": 28},
  {"name": "Marcos", "abbrev": "Mc", "api": "mc", "json": "mc", "chapters": 16},
  {"name": "Lucas", "abbrev": "Lc", "api": "lc", "json": "lc", "chapters": 24},
  {"name": "João", "abbrev": "Jo", "api": "jo", "json": "jo", "chapters": 21},
  {"name": "Atos", "abbrev": "At", "api": "at", "json": "at", "chapters": 28},
  {"name": "Romanos", "abbrev": "Rm", "api": "rm", "json": "rm", "chapters": 16},
  {"name": "1 Coríntios", "abbrev": "1Co", "api": "1co", "json": "1co", "chapters": 16},
  {"name": "2 Coríntios", "abbrev": "2Co", "api": "2co", "json": "2co", "chapters": 13},
  {"name": "Gálatas", "abbrev": "Gl", "api": "gl", "json": "gl", "chapters": 6},
  {"name": "Efésios", "abbrev": "Ef", "api": "ef", "json": "ef", "chapters": 6},
  {"name": "Filipenses", "abbrev": "Fp", "api": "fp", "json": "fp", "chapters": 4},
  {"name": "Colossenses", "abbrev": "Cl", "api": "cl", "json": "cl", "chapters": 4},
  {"name": "1 Tessalonicenses", "abbrev": "1Ts", "api": "1ts", "json": "1ts", "chapters": 5},
  {"name": "2 Tessalonicenses", "abbrev": "2Ts", "api": "2ts", "json": "2ts", "chapters": 3},
  {"name": "1 Timóteo", "abbrev": "1Tm", "api": "1tm", "json": "1tn", "chapters": 6},
  {"name": "2 Timóteo", "abbrev": "2Tm", "api": "2tm", "json": "2tm", "chapters": 4},
  {"name": "Tito", "abbrev": "Tt", "api": "tt", "json": "tt", "chapters": 3},
  {"name": "Filemom", "abbrev": "Fm", "api": "fm", "json": "fm", "chapters": 1},
  {"name": "Hebreus", "abbrev": "Hb", "api": "hb", "json": "hb", "chapters": 13},
  {"name": "Tiago", "abbrev": "Tg", "api": "tg", "json": "tg", "chapters": 5},
  {"name": "1 Pedro", "abbrev": "1Pe", "api": "1pe", "json": "1pe", "chapters": 5},
  {"name": "2 Pedro", "abbrev": "2Pe", "api": "2pe", "json": "2pe", "chapters": 3},
  {"name": "1 João", "abbrev": "1Jo", "api": "1jo", "json": "1jo", "chapters": 5},
  {"name": "2 João", "abbrev": "2Jo", "api": "2jo", "json": "2jo", "chapters": 1},
  {"name": "3 João", "abbrev": "3Jo", "api": "3jo", "json": "3jo", "chapters": 1},
  {"name": "Judas", "abbrev": "Jd", "api": "jd", "json": "jd", "chapters": 1},
  {"name": "Apocalipse", "abbrev": "Ap", "api": "ap", "json": "ap", "chapters": 22},
];

function findBook(param: string) {
  const p = param.trim().toLowerCase();
  return BOOKS.find(
    (b) =>
      b.api === p || b.abbrev.toLowerCase() === p || b.json.toLowerCase() === p,
  );
}

function supabaseAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

function genericPreview(url: string, kicker: string): PreviewData {
  return {
    title: GENERIC_TITLE,
    ogTitle: GENERIC_TITLE,
    description: GENERIC_DESCRIPTION,
    url,
    image: GENERIC_IMAGE,
    imageWidth: 1200,
    imageHeight: 630,
    kicker,
    found: false,
  };
}

// ---------- dados por tipo ----------

async function findEstudo(slug: string) {
  if (!/^[A-Za-z0-9]{4,12}$/.test(slug)) return null;
  const { data, error } = await supabaseAdmin()
    .from("admin_revistas")
    .select("id, title, description, image_url, category")
    .eq("is_active", true);
  if (error || !data) return null;
  return data.find((r: { id: string }) =>
    String(r.id).toLowerCase().startsWith(slug.toLowerCase())
  ) ?? null;
}

async function estudoPreview(slug: string): Promise<PreviewData> {
  const url = `${APP_ORIGIN}/e/${slug}`;
  const base = genericPreview(url, "Biblioteca de Estudos");
  const found = await findEstudo(slug).catch(() => null);
  if (!found) return base;
  const tema = cleanText(String(found.category ?? "").split("/").pop() ?? "");
  return {
    title: `${found.title} — Biblioteca de Estudos`,
    ogTitle: String(found.title),
    description: truncate(
      found.description ||
        "Estudo completo: contexto, versículo por versículo e aplicação para hoje.",
      200,
    ),
    url,
    // Imagem servida pela própria função (arte paisagem leve ou cartão
    // com título), nunca a arte crua retrato/pesada que o WhatsApp ignora.
    image: `${FUNC_ORIGIN}/preview/img/estudo/${slug}.jpg`,
    imageWidth: 1200,
    imageHeight: 630,
    imageType: found.image_url ? "image/jpeg" : "image/png",
    kicker: "Biblioteca de Estudos",
    sub: tema ? `Parábolas de Jesus · ${tema}` : undefined,
    found: true,
  };
}

interface RawHino {
  numero: number;
  titulo: string;
  secoes: Array<{ tipo?: string; linhas?: string[] }>;
}

let harpaCache: RawHino[] | null = null;
async function loadHarpaJson(): Promise<RawHino[]> {
  if (harpaCache) return harpaCache;
  const res = await fetch(`${APP_ORIGIN}/harpa/harpa-crista.json`);
  if (!res.ok) throw new Error(`harpa json HTTP ${res.status}`);
  const raw = (await res.json()) as { hinos: RawHino[] };
  harpaCache = raw.hinos ?? [];
  return harpaCache;
}

/** Hino do JSON público com a edição do admin (harpa_overrides) por cima. */
async function findHino(
  number: number,
): Promise<{ titulo: string; secoes: RawHino["secoes"] } | null> {
  const [hinos, override] = await Promise.all([
    loadHarpaJson().catch(() => [] as RawHino[]),
    supabaseAdmin()
      .from("harpa_overrides")
      .select("title, secoes")
      .eq("number", number)
      .maybeSingle()
      .then((r) => r.data)
      .catch(() => null),
  ]);
  const base = hinos.find((h) => h.numero === number);
  if (!base && !override) return null;
  return {
    titulo: override?.title || base?.titulo || "",
    secoes: override?.secoes || base?.secoes || [],
  };
}

async function harpaPreview(number: number): Promise<PreviewData> {
  const url = `${APP_ORIGIN}/harpa/${number}`;
  const base = genericPreview(url, "Harpa Cristã");
  const hino = await findHino(number).catch(() => null);
  if (!hino) return base;
  const titulo = titleCase(hino.titulo);
  const trecho = firstStropheText(hino.secoes);
  return {
    title: `Harpa Cristã ${number} — ${titulo} | Bíblia do Atalaia`,
    ogTitle: `Harpa Cristã ${number} — ${titulo}`,
    description: trecho
      ? truncate(trecho, 200)
      : `Cante o hino ${number} da Harpa Cristã na Bíblia do Atalaia.`,
    url,
    image: `${FUNC_ORIGIN}/preview/img/harpa/${number}.png`,
    imageWidth: 1200,
    imageHeight: 630,
    kicker: "Harpa Cristã",
    found: true,
  };
}

async function findCantico(number: number) {
  const { data, error } = await supabaseAdmin()
    .from("canticos")
    .select("numero, titulo, letra_json, categoria")
    .eq("numero", number)
    .eq("publicado", true)
    .order("id")
    .limit(1);
  if (error || !data?.length) return null;
  return data[0];
}

async function canticoPreview(number: number): Promise<PreviewData> {
  const url = `${APP_ORIGIN}/canticos/${number}`;
  const base = genericPreview(url, "Cânticos");
  const cantico = await findCantico(number).catch(() => null);
  if (!cantico) return base;
  const trecho = firstBlockText(cantico.letra_json);
  return {
    title: `${cantico.titulo} — Cânticos | Bíblia do Atalaia`,
    ogTitle: String(cantico.titulo),
    description: trecho
      ? truncate(trecho, 200)
      : "Cante com a letra na Bíblia do Atalaia.",
    url,
    image: `${FUNC_ORIGIN}/preview/img/canticos/${number}.png`,
    imageWidth: 1200,
    imageHeight: 630,
    kicker: "Cânticos",
    sub: cantico.categoria ? cleanText(String(cantico.categoria)) : undefined,
    found: true,
  };
}

type BibleJson = Array<{ abbrev: string; chapters: string[][] }>;
let nviCache: BibleJson | null = null;
async function loadNvi(): Promise<BibleJson> {
  if (nviCache) return nviCache;
  const res = await fetch(`${APP_ORIGIN}/biblias/NVI.json`);
  if (!res.ok) throw new Error(`NVI json HTTP ${res.status}`);
  nviCache = (await res.json()) as BibleJson;
  return nviCache;
}

async function capituloPreview(
  params: URLSearchParams,
): Promise<PreviewData> {
  const bookParam = params.get("book")?.trim() ?? "";
  const chapter = Number(params.get("chapter"));
  const verseParam = Number(params.get("verse"));
  const verses = parseVersesParam(params.get("verses") ?? undefined);
  const highlighted =
    verses.length > 0
      ? verses
      : Number.isInteger(verseParam) && verseParam > 0
        ? [verseParam]
        : [];

  const query = new URLSearchParams();
  if (bookParam) query.set("book", bookParam);
  if (Number.isInteger(chapter) && chapter > 0) {
    query.set("chapter", String(chapter));
  }
  if (highlighted.length) {
    query.set("verse", String(Math.min(...highlighted)));
    if (verses.length) query.set("verses", params.get("verses")!.trim());
  }
  const url = `${APP_ORIGIN}/biblia${query.toString() ? `?${query}` : ""}`;
  const base = genericPreview(url, "Bíblia do Atalaia");

  const book = bookParam ? findBook(bookParam) : undefined;
  if (!book) {
    // /biblia sem livro: preview da seção Bíblia (não é erro).
    return {
      ...base,
      title: SECTIONS.biblia.title,
      ogTitle: SECTIONS.biblia.title,
      description: SECTIONS.biblia.description,
      image: `${FUNC_ORIGIN}/preview/img/secao/biblia.png`,
      imageType: "image/png",
      found: true,
    };
  }
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > book.chapters) {
    return {
      ...base,
      title: `${book.name} — Bíblia do Atalaia`,
      ogTitle: `${book.name} — Bíblia do Atalaia`,
      description: `Leia ${book.name} (${book.chapters} capítulo${book.chapters === 1 ? "" : "s"}) na Bíblia do Atalaia.`,
      image: `${FUNC_ORIGIN}/preview/img/secao/biblia.png`,
      imageType: "image/png",
      found: true,
    };
  }

  const reference = highlighted.length
    ? `${book.name} ${chapter}:${formatVerseRanges(highlighted)}`
    : `${book.name} ${chapter}`;

  // Texto do capítulo (NVI, mesma versão padrão do app). Se o JSON falhar,
  // o preview continua próprio, só sem o trecho.
  let description = `Leia ${reference} na Bíblia do Atalaia.`;
  try {
    const data = await loadNvi();
    const bookData = data.find(
      (b) => b.abbrev.toLowerCase() === book.json.toLowerCase(),
    );
    const chapterVerses = bookData?.chapters[chapter - 1] ?? [];
    const wanted = highlighted.length ? highlighted : [1];
    const texts = wanted
      .map((v) => chapterVerses[v - 1])
      .filter(Boolean)
      .map((t) => cleanText(t));
    if (texts.length) description = truncate(texts.join(" "), 200);
  } catch {
    // mantém a descrição de referência
  }

  const imageParams = highlighted.length
    ? `?verse=${Math.min(...highlighted)}`
    : "";
  return {
    title: `${reference} — Bíblia do Atalaia`,
    ogTitle: reference,
    description,
    url,
    image: `${FUNC_ORIGIN}/preview/img/capitulo/${book.api}-${chapter}.png${imageParams}`,
    imageWidth: 1200,
    imageHeight: 630,
    kicker: "Bíblia do Atalaia",
    sub: highlighted.length ? `${book.name} ${chapter} · NVI` : "NVI",
    found: true,
  };
}


// ---------- seções e certificado (fatia 7) ----------

function sectionPreview(key: string, params: URLSearchParams): PreviewData {
  // Variantes que já existem na URL do app ganham título próprio.
  if (key === "inicio" && params.get("tab") === "comunidade") key = "comunidade";
  const def = SECTIONS[key];
  if (!def) return genericPreview(APP_ORIGIN, "Bíblia do Atalaia");
  let title = def.title;
  let url = `${APP_ORIGIN}${def.path}`;
  if (key === "perfil") {
    const secao = params.get("secao") ?? "";
    if (PERFIL_SECOES[secao]) {
      title = `${PERFIL_SECOES[secao]} — Bíblia do Atalaia`;
      url = `${APP_ORIGIN}/perfil?secao=${encodeURIComponent(secao)}`;
    }
  }
  return {
    title,
    ogTitle: title,
    description: def.description,
    url,
    image: `${FUNC_ORIGIN}/preview/img/secao/${key}.png`,
    imageWidth: 1200,
    imageHeight: 630,
    imageType: "image/png",
    kicker: def.kicker,
    found: true,
  };
}

/** Certificado: preview genérico do ministério, NUNCA dado pessoal
 *  (o código da URL não é consultado nem exibido no OG). */
function certificadoPreview(): PreviewData {
  return sectionPreview("certificado", new URLSearchParams());
}

async function bibliotecaPreview(
  params: URLSearchParams,
): Promise<PreviewData> {
  const pasta = cleanText(params.get("pasta") ?? "");
  if (!pasta) return sectionPreview("biblioteca", params);
  const nome = pastaDisplayName(pasta);
  const url =
    `${APP_ORIGIN}/estudos/revistas?pasta=${encodeURIComponent(pasta)}`;
  // Contagem de estudos da pasta (categoria exata ou subpasta dela;
  // "Todas as Parábolas" é pasta virtual sobre a categoria-mãe).
  let count: number | null = null;
  try {
    const { data, error } = await supabaseAdmin()
      .from("admin_revistas")
      .select("category")
      .eq("is_active", true);
    if (!error && data) {
      const raiz = pasta === "Todas as Parábolas"
        ? "Parábolas de Jesus"
        : pasta;
      count = data.filter((r: { category: string | null }) => {
        const cat = cleanText(String(r.category ?? ""));
        return cat === raiz || cat.startsWith(`${raiz}/`);
      }).length;
    }
  } catch {
    // sem contagem o preview da pasta continua próprio
  }
  return {
    title: `${nome} — Biblioteca de Estudos`,
    ogTitle: nome,
    description: count !== null
      ? `${estudosCountText(count)} na Biblioteca de Estudos do Ministério Atalaias de Betel, com PDF e áudio.`
      : "Estudos na Biblioteca de Estudos do Ministério Atalaias de Betel, com PDF e áudio.",
    url,
    image: `${FUNC_ORIGIN}/preview/img/pasta/${encodeURIComponent(pasta)}.png`,
    imageWidth: 1200,
    imageHeight: 630,
    imageType: "image/png",
    kicker: "Biblioteca de Estudos",
    sub: count !== null ? estudosCountText(count) : undefined,
    found: true,
  };
}

// ---------- imagem gerada (padrão da função og) ----------

const YOGA_WASM = "https://unpkg.com/yoga-wasm-web@0.3.3/dist/yoga.wasm";
const RESVG_WASM = "https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm";
const FONT_REGULAR =
  "https://unpkg.com/@fontsource/inter@5.0.16/files/inter-latin-400-normal.woff";
const FONT_BOLD =
  "https://unpkg.com/@fontsource/inter@5.0.16/files/inter-latin-700-normal.woff";

let imgReady: Promise<{ fontRegular: ArrayBuffer; fontBold: ArrayBuffer }> | null =
  null;
async function ensureImgReady() {
  if (imgReady) return imgReady;
  imgReady = (async () => {
    const [yogaBuf, resvgBuf, fontRegular, fontBold] = await Promise.all([
      fetch(YOGA_WASM).then((r) => r.arrayBuffer()),
      fetch(RESVG_WASM).then((r) => r.arrayBuffer()),
      fetch(FONT_REGULAR).then((r) => r.arrayBuffer()),
      fetch(FONT_BOLD).then((r) => r.arrayBuffer()),
    ]);
    initSatori(await initYoga(yogaBuf));
    await initWasm(resvgBuf);
    return { fontRegular, fontBold };
  })();
  return imgReady;
}

function el(
  type: string,
  props: Record<string, unknown>,
  ...children: unknown[]
): unknown {
  return {
    type,
    props: { ...props, children: children.length <= 1 ? children[0] : children },
  };
}

async function renderCardPng(card: {
  kicker: string;
  headline: string;
  snippet: string;
  footer: string;
}): Promise<Response> {
  const { fontRegular, fontBold } = await ensureImgReady();
  const snippet = truncate(card.snippet, 220);
  const tree = el(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 80px",
        background: "linear-gradient(135deg,#1a1436 0%,#0b0b1a 55%,#0a1a2a 100%)",
        color: "#f4f1ff",
        fontFamily: "Inter",
      },
    },
    el(
      "div",
      { style: { display: "flex", alignItems: "center", gap: 16 } },
      el(
        "div",
        {
          style: {
            width: 44,
            height: 44,
            borderRadius: 12,
            background: "linear-gradient(135deg,#7c6bff,#4f8dff)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 26,
            fontWeight: 700,
            color: "#fff",
          },
        },
        "A",
      ),
      el(
        "div",
        {
          style: {
            fontSize: 22,
            letterSpacing: 2,
            textTransform: "uppercase",
            color: "#b3a9e6",
            fontWeight: 600,
          },
        },
        card.kicker,
      ),
    ),
    el(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: 20 } },
      el(
        "div",
        {
          style: {
            fontSize: card.headline.length > 42 ? 44 : 56,
            lineHeight: 1.2,
            fontWeight: 700,
            color: "#ffffff",
            display: "flex",
          },
        },
        card.headline,
      ),
      snippet
        ? el(
            "div",
            {
              style: {
                fontSize: snippet.length > 150 ? 30 : 34,
                lineHeight: 1.4,
                color: "#ded9f2",
                fontWeight: 500,
                display: "flex",
              },
            },
            snippet,
          )
        : el("div", { style: { display: "flex" } }, ""),
    ),
    el(
      "div",
      {
        style: {
          fontSize: 24,
          color: "#8a80c4",
          fontWeight: 600,
          display: "flex",
        },
      },
      card.footer,
    ),
  );

  const svg = await satori(tree as never, {
    width: 1200,
    height: 630,
    fonts: [
      { name: "Inter", data: fontRegular, weight: 400, style: "normal" },
      { name: "Inter", data: fontBold, weight: 700, style: "normal" },
    ],
  });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } })
    .render()
    .asPng();
  return new Response(png, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      // Conteúdo pode ser editado (override do hino, letra do cântico):
      // cache forte, mas não imutável como o slug de versículo.
      "Cache-Control": "public, max-age=86400, s-maxage=604800",
    },
  });
}

async function imageResponse(
  kind: string,
  id: string,
  params: URLSearchParams,
): Promise<Response> {
  try {
    if (kind === "estudo") {
      const estudo = await findEstudo(id).catch(() => null);
      if (!estudo) return new Response("Not Found", { status: 404 });
      const transformUrl = estudo.image_url
        ? estudoArteTransformUrl(String(estudo.image_url))
        : null;
      if (transformUrl) {
        try {
          const res = await fetch(transformUrl);
          const type = res.headers.get("content-type") ?? "";
          if (res.ok && type.startsWith("image/")) {
            return new Response(await res.arrayBuffer(), {
              status: 200,
              headers: {
                "Content-Type": "image/jpeg",
                "Cache-Control": "public, max-age=86400, s-maxage=604800",
              },
            });
          }
        } catch {
          // cai no cartão gerado abaixo
        }
      }
      // Fallback: cartão gerado só com título (arte ausente/fora do
      // Storage ou transformação indisponível) — nunca 500 p/ crawler.
      return await renderCardPng({
        kicker: "Biblioteca de Estudos",
        headline: String(estudo.title),
        snippet: truncate(String(estudo.description ?? ""), 220),
        footer: "Biblioteca de Estudos · Ministério Atalaias de Betel",
      });
    }
    if (kind === "secao") {
      const def = SECTIONS[id];
      if (!def) return new Response("Not Found", { status: 404 });
      return await renderCardPng({
        kicker: def.kicker,
        headline: def.headline,
        snippet: def.snippet,
        footer: "Bíblia do Atalaia · Ministério Atalaias de Betel",
      });
    }
    if (kind === "pasta") {
      const pasta = cleanText(decodeURIComponent(id)).slice(0, 120);
      if (!pasta) return new Response("Not Found", { status: 404 });
      return await renderCardPng({
        kicker: "Biblioteca de Estudos",
        headline: pastaDisplayName(pasta),
        snippet: pasta.includes("/")
          ? pasta.split("/").slice(0, -1).join(" · ")
          : "Acervo do Ministério Atalaias de Betel",
        footer: "Biblioteca de Estudos · Bíblia do Atalaia",
      });
    }
    if (kind === "harpa") {
      const number = Number(id);
      const hino = Number.isInteger(number)
        ? await findHino(number).catch(() => null)
        : null;
      if (!hino) return new Response("Not Found", { status: 404 });
      return await renderCardPng({
        kicker: "Harpa Cristã",
        headline: `${number} — ${titleCase(hino.titulo)}`,
        snippet: firstStropheText(hino.secoes),
        footer: "Bíblia do Atalaia",
      });
    }
    if (kind === "canticos") {
      const number = Number(id);
      const cantico = Number.isInteger(number)
        ? await findCantico(number).catch(() => null)
        : null;
      if (!cantico) return new Response("Not Found", { status: 404 });
      return await renderCardPng({
        kicker: "Cânticos",
        headline: String(cantico.titulo),
        snippet: firstBlockText(cantico.letra_json),
        footer: "Bíblia do Atalaia",
      });
    }
    if (kind === "capitulo") {
      const m = id.match(/^([a-z0-9]+)-(\d+)$/i);
      const book = m ? findBook(m[1]) : undefined;
      const chapter = m ? Number(m[2]) : NaN;
      if (!book || chapter < 1 || chapter > book.chapters) {
        return new Response("Not Found", { status: 404 });
      }
      const verse = Number(params.get("verse"));
      const hasVerse = Number.isInteger(verse) && verse > 0;
      let snippet = "";
      try {
        const data = await loadNvi();
        const bookData = data.find(
          (b) => b.abbrev.toLowerCase() === book.json.toLowerCase(),
        );
        snippet = cleanText(
          bookData?.chapters[chapter - 1]?.[hasVerse ? verse - 1 : 0] ?? "",
        );
      } catch {
        // cartão sem trecho continua digno
      }
      return await renderCardPng({
        kicker: "Bíblia do Atalaia",
        headline: hasVerse
          ? `${book.name} ${chapter}:${verse}`
          : `${book.name} ${chapter}`,
        snippet,
        footer: "Nova Versão Internacional (NVI)",
      });
    }
    return new Response("Not Found", { status: 404 });
  } catch (e) {
    console.error("preview image error:", e);
    // Crawler nunca recebe 500: imagem genérica como último recurso.
    return Response.redirect(GENERIC_IMAGE, 302);
  }
}

// ---------- humano: shell do SPA na mesma URL ----------

async function spaShellResponse(): Promise<Response> {
  try {
    const res = await fetch(`${APP_ORIGIN}/index.html`, {
      headers: { "Cache-Control": "no-cache" },
    });
    if (!res.ok) throw new Error(`index HTTP ${res.status}`);
    const html = await res.text();
    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-cache",
        Vary: "User-Agent",
      },
    });
  } catch (e) {
    console.error("preview shell error:", e);
    // Último recurso: home do app (nunca loop de redirect na mesma URL).
    return Response.redirect(`${APP_ORIGIN}/`, 302);
  }
}

// ---------- entrada ----------

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // /functions/v1/preview/<tipo>/<id> -> segmentos após "preview"
  const segments = url.pathname.split("/").filter(Boolean);
  const at = segments.indexOf("preview");
  const rest = at >= 0 ? segments.slice(at + 1) : segments;
  const [kind, rawId] = rest;

  // Imagem gerada: preview/img/<tipo>/<id>.png
  if (kind === "img" && rest[1] && rest[2]) {
    return imageResponse(rest[1], rest[2].replace(/\.(png|jpg)$/i, ""), url.searchParams);
  }

  const bot = isBotUA(req.headers.get("user-agent") ?? "");
  if (!bot) return spaShellResponse();

  let preview: PreviewData;
  try {
    if (kind === "e" && rawId) {
      preview = await estudoPreview(decodeURIComponent(rawId));
    } else if (kind === "harpa" && /^\d+$/.test(rawId ?? "")) {
      preview = await harpaPreview(Number(rawId));
    } else if (kind === "canticos" && /^\d+$/.test(rawId ?? "")) {
      preview = await canticoPreview(Number(rawId));
    } else if (kind === "biblia") {
      preview = await capituloPreview(url.searchParams);
    } else if (kind === "secao" && rawId) {
      preview = sectionPreview(decodeURIComponent(rawId), url.searchParams);
    } else if (kind === "biblioteca") {
      preview = await bibliotecaPreview(url.searchParams);
    } else if (kind === "certificado") {
      preview = certificadoPreview();
    } else {
      preview = genericPreview(APP_ORIGIN, "Bíblia do Atalaia");
    }
  } catch (e) {
    console.error("preview error:", e);
    preview = genericPreview(APP_ORIGIN, "Bíblia do Atalaia");
  }

  return new Response(buildOgHtml(preview), {
    status: preview.found ? 200 : 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Mesmo padrão de s/cs; Vary impede cache compartilhado misturar
      // HTML de crawler com shell de humano na mesma URL.
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      Vary: "User-Agent",
      "X-Robots-Tag": "index, follow",
    },
  });
});
