/**
 * Modo Targum — camadas de entendimento (sem IA, salvo a nuance).
 *
 * Tudo aqui deriva da morfologia palavra a palavra que já vem no dado
 * do capítulo (hebraico OSHB / grego Robinson) e do índice léxico
 * estático em /targum/lex/<prefixo>.json (concordância + família por
 * raiz, gerado da mesma base). Nenhuma fonte é exibida na leitura.
 */
import type { TargumVerse, TargumWord } from "@/lib/targum";

/** Livros na ordem canônica: [apiAbbrev, nome] — índice do léxico. */
export const TARGUM_BOOK_LIST: [string, string][] = [
  ["gn", "Gênesis"], ["ex", "Êxodo"], ["lv", "Levítico"], ["nm", "Números"],
  ["dt", "Deuteronômio"], ["js", "Josué"], ["jz", "Juízes"], ["rt", "Rute"],
  ["1sm", "1 Samuel"], ["2sm", "2 Samuel"], ["1rs", "1 Reis"], ["2rs", "2 Reis"],
  ["1cr", "1 Crônicas"], ["2cr", "2 Crônicas"], ["ed", "Esdras"], ["ne", "Neemias"],
  ["et", "Ester"], ["job", "Jó"], ["sl", "Salmos"], ["pv", "Provérbios"],
  ["ec", "Eclesiastes"], ["ct", "Cânticos"], ["is", "Isaías"], ["jr", "Jeremias"],
  ["lm", "Lamentações"], ["ez", "Ezequiel"], ["dn", "Daniel"], ["os", "Oseias"],
  ["jl", "Joel"], ["am", "Amós"], ["ob", "Obadias"], ["jn", "Jonas"],
  ["mq", "Miquéias"], ["na", "Naum"], ["hc", "Habacuque"], ["sf", "Sofonias"],
  ["ag", "Ageu"], ["zc", "Zacarias"], ["ml", "Malaquias"], ["mt", "Mateus"],
  ["mc", "Marcos"], ["lc", "Lucas"], ["jo", "João"], ["at", "Atos"],
  ["rm", "Romanos"], ["1co", "1 Coríntios"], ["2co", "2 Coríntios"],
  ["gl", "Gálatas"], ["ef", "Efésios"], ["fp", "Filipenses"], ["cl", "Colossenses"],
  ["1ts", "1 Tessalonicenses"], ["2ts", "2 Tessalonicenses"], ["1tm", "1 Timóteo"],
  ["2tm", "2 Timóteo"], ["tt", "Tito"], ["fm", "Filemom"], ["hb", "Hebreus"],
  ["tg", "Tiago"], ["1pe", "1 Pedro"], ["2pe", "2 Pedro"], ["1jo", "1 João"],
  ["2jo", "2 João"], ["3jo", "3 João"], ["jd", "Judas"], ["ap", "Apocalipse"],
];

export interface WordLesson {
  /** Ex.: "Verbo — qatal (ação concluída), 3ª pessoa do singular" */
  headline: string;
  /** O que a forma muda no sentido, em português simples. */
  meaning: string;
  /** Detalhes curtos: tronco/voz, gênero, número, sufixo etc. */
  details: string[];
  isVerb: boolean;
  /** Rótulo curto do tempo/aspecto para a linha do tempo do capítulo. */
  tenseLabel?: string;
  tenseKind?: "passado" | "presente" | "futuro" | "ordem" | "forma";
}

const HEB_STEM: Record<string, string> = {
  q: "Qal (tronco simples, voz ativa)",
  N: "Nifal (voz passiva/reflexiva do Qal)",
  p: "Piel (intensivo/ativo)",
  P: "Pual (passiva do Piel)",
  h: "Hifil (causativo: fazer alguém fazer)",
  H: "Hofal (passiva do Hifil)",
  t: "Hitpael (reflexivo/recíproco)",
  o: "Polel", O: "Polal", r: "Hitpolel", m: "Poel", M: "Poal",
  k: "Palel", K: "Pulal", Q: "Qal passivo", l: "Pilpel", L: "Polpal",
  f: "Hitpalpel", D: "Nitpael", j: "Pealal", i: "Pilel", u: "Hotpaal",
  c: "Tifil", v: "Hishtafel", w: "Nifal (variante)", y: "Hitafal", z: "Shafel",
};

const HEB_FORM: Record<string, { name: string; meaning: string; kind: WordLesson["tenseKind"] }> = {
  p: { name: "qatal (perfeito)", kind: "passado", meaning: "Ação vista como concluída, inteira — no hebraico o foco é o aspecto (completa), não só o relógio: costuma narrar fato passado ou verdade já estabelecida." },
  q: { name: "qatal com vav (weqatal)", kind: "futuro", meaning: "Qatal ligado pelo “e” (vav): a ação se projeta para frente — sequência futura, promessa ou instrução que continua." },
  i: { name: "yiqtol (imperfeito)", kind: "futuro", meaning: "Ação vista em curso, repetida ou ainda por vir — o hebraico não fecha a ação: pode ser futuro, hábito ou possibilidade, conforme o contexto." },
  w: { name: "wayyiqtol (narrativo)", kind: "passado", meaning: "A forma clássica da narrativa hebraica: “e então aconteceu…” — empurra a história para o próximo fato passado." },
  h: { name: "coortativo", kind: "ordem", meaning: "Vontade/desejo de quem fala: “que eu faça / deixem-me fazer”." },
  j: { name: "jussivo", kind: "ordem", meaning: "Ordem ou desejo dirigido a outra pessoa: “que ele faça / faça-se”." },
  v: { name: "imperativo", kind: "ordem", meaning: "Ordem direta a quem ouve: faça!" },
  r: { name: "particípio ativo", kind: "presente", meaning: "Ação em andamento ou característica contínua — como “aquele que guarda”, um retrato vivo, não um fato fechado." },
  s: { name: "particípio passivo", kind: "presente", meaning: "Estado resultante de uma ação recebida: “o que foi feito/escrito”." },
  a: { name: "infinitivo absoluto", kind: "forma", meaning: "Forma de reforço: intensifica o verbo vizinho (“certamente morrerás”) ou funciona como ordem/resumo." },
  c: { name: "infinitivo construto", kind: "forma", meaning: "“Para fazer / ao fazer” — liga a ação ao seu propósito ou momento." },
};

const PERSON: Record<string, string> = { "1": "1ª pessoa", "2": "2ª pessoa", "3": "3ª pessoa" };
const GENDER: Record<string, string> = { m: "masculino", f: "feminino", c: "comum (m/f)", b: "ambos" };
const NUMBER: Record<string, string> = { s: "singular", p: "plural", d: "dual (par)" };
const STATE: Record<string, string> = {
  a: "estado absoluto", c: "estado construto (ligado ao nome seguinte: “X de Y”)",
  d: "determinado (com artigo)",
};

function hebPersonGenderNumber(code: string): string {
  // ex.: 3ms, 1cs, 2mp, 3fs, 1cp
  const m = code.match(/^([123])([mfcb])([spd])$/);
  if (!m) return "";
  return `${PERSON[m[1]]} do ${NUMBER[m[3]]}${m[2] === "c" || m[2] === "b" ? "" : ` ${GENDER[m[2]]}`}`;
}

function decodeHebrew(word: TargumWord): WordLesson {
  const morph = word[4] || "";
  const parts = morph.replace(/^H/, "").split("/");
  const details: string[] = [];
  // Prefixos colados (conjuração, preposição, artigo) viram detalhe.
  for (const p of parts.slice(0, -1)) {
    if (p === "c" || p === "C") details.push("começa com o vav (“e/então”) colado");
    else if (p.startsWith("R")) details.push("preposição colada na frente (em/de/para/conforme o contexto)");
    else if (p.startsWith("Td")) details.push("artigo definido colado (o/a)");
    else if (p.startsWith("T")) details.push("partícula colada na frente");
  }
  // A parte principal é a primeira que não é prefixo nem sufixo:
  // HVqrmsc/Sp1bs = particípio + sufixo "meu" (não é "sufixo" sozinho).
  const main =
    parts.find((p) => /^[VNAPD]/.test(p)) ||
    parts.filter((p) => !p.startsWith("Sp")).pop() ||
    parts[parts.length - 1];
  const suffix = parts.find((p) => p.startsWith("Sp"));
  if (suffix) {
    const who = hebPersonGenderNumber(suffix.slice(2));
    if (who) details.push(`sufixo pronominal colado no fim: pertence a ${who} (“meu/teu/dele…” conforme a pessoa)`);
  }

  if (main.startsWith("V")) {
    const stem = main[1] || "q";
    const form = HEB_FORM[main[2] || ""] || { name: "forma verbal", meaning: "", kind: "forma" as const };
    const rest = main.slice(3);
    const who = hebPersonGenderNumber(rest);
    const participleGN = rest.match(/^([mfcb])([spd])([acd])$/);
    if (HEB_STEM[stem]) details.unshift(`tronco ${HEB_STEM[stem]}`);
    if (participleGN) details.push(`${GENDER[participleGN[1]]} ${NUMBER[participleGN[2]]}, ${STATE[participleGN[3]]}`);
    return {
      headline: `Verbo — ${form.name}${who ? `, ${who}` : ""}`,
      meaning: form.meaning,
      details,
      isVerb: true,
      tenseLabel: form.name.split(" ")[0],
      tenseKind: form.kind,
    };
  }
  if (main.startsWith("N")) {
    const kind = main[1] === "p" ? "nome próprio" : "substantivo";
    const g = main[2], n = main[3], st = main[4];
    if (GENDER[g]) details.push(`${GENDER[g]} ${NUMBER[n] || ""}`.trim());
    if (STATE[st]) details.push(STATE[st]);
    return {
      headline: kind === "nome próprio" ? "Nome próprio" : "Substantivo",
      meaning: st === "c"
        ? "Está no estado construto: colado ao nome seguinte, forma um “X de Y” — o sentido se completa na palavra ao lado."
        : "Nomeia pessoa, lugar, coisa ou ideia no texto original.",
      details, isVerb: false,
    };
  }
  if (main.startsWith("A")) {
    const g = main[2], n = main[3], st = main[4];
    if (GENDER[g]) details.push(`${GENDER[g]} ${NUMBER[n] || ""}`.trim());
    if (STATE[st]) details.push(STATE[st]);
    return { headline: "Adjetivo", meaning: "Qualifica o substantivo — concorda com ele em gênero e número.", details, isVerb: false };
  }
  if (main.startsWith("P")) {
    const who = hebPersonGenderNumber(main.slice(2));
    return { headline: `Pronome${who ? ` — ${who}` : ""}`, meaning: "Aponta para quem o texto já apresentou, sem repetir o nome.", details, isVerb: false };
  }
  if (main.startsWith("R")) return { headline: "Preposição", meaning: "Liga a palavra seguinte à frase: em, de, para, com, sobre… o sentido exato vem do contexto.", details, isVerb: false };
  if (main.startsWith("C")) return { headline: "Conjunção", meaning: "Liga orações ou palavras (“e”, “mas”, “porque” conforme o contexto).", details, isVerb: false };
  if (main.startsWith("T")) {
    const sub: Record<string, [string, string]> = {
      d: ["Artigo definido", "O “o/a” do hebraico: aponta algo específico e conhecido."],
      n: ["Negação", "Nega a ação ou afirmação (“não”)."],
      i: ["Partícula de pergunta", "Abre uma pergunta no original."],
      r: ["Pronome relativo", "“Que/o qual” — liga a explicação ao nome anterior."],
      o: ["Marcador de objeto (et)", "Marca quem recebe a ação do verbo; em português normalmente não se traduz, mas mostra o alvo da ação."],
      j: ["Interjeição", "Expressão de emoção/atenção no original."],
      m: ["Partícula demonstrativa", "“Eis/veja” — chama a atenção para o que vem."],
      a: ["Partícula de afirmação", "Reforça a afirmação."],
      c: ["Conjunção subordinativa", "Liga a oração dependente (“porque”, “para que”, “quando”…)."],
      e: ["Partícula de ênfase", "Reforça o que é dito."],
    };
    const [h, m] = sub[main[1]] || ["Partícula", "Palavra de ligação/função no original."];
    return { headline: h, meaning: m, details, isVerb: false };
  }
  if (main.startsWith("D")) return { headline: "Advérbio", meaning: "Modifica o verbo ou a frase: como, quando, onde ou quanto.", details, isVerb: false };
  if (main.startsWith("S")) return { headline: "Sufixo pronominal", meaning: "Pronome colado no fim da palavra (“meu”, “teu”, “dele”…).", details, isVerb: false };
  return { headline: "Palavra do original", meaning: "", details, isVerb: false };
}

const GRK_TENSE: Record<string, { name: string; meaning: string; kind: WordLesson["tenseKind"] }> = {
  P: { name: "presente", kind: "presente", meaning: "Ação em curso ou habitual — o grego mostra a cena acontecendo, não um fato fechado." },
  I: { name: "imperfeito", kind: "passado", meaning: "Ação passada em andamento ou repetida: “estava fazendo / fazia”." },
  F: { name: "futuro", kind: "futuro", meaning: "Ação projetada para frente: promessa, previsão ou consequência." },
  A: { name: "aoristo", kind: "passado", meaning: "Ação vista como um todo, de uma vez — o tempo da narrativa grega. Não diz se foi rápida ou demorada; só apresenta o fato inteiro." },
  R: { name: "perfeito", kind: "presente", meaning: "Ação feita no passado com efeito que continua até agora — o resultado está de pé." },
  L: { name: "mais-que-perfeito", kind: "passado", meaning: "Estado resultante no passado: já tinha acontecido e o efeito permanecia então." },
  X: { name: "forma verbal", kind: "forma", meaning: "" },
};
const GRK_VOICE: Record<string, string> = {
  A: "voz ativa (o sujeito faz a ação)",
  M: "voz média (o sujeito age com envolvimento próprio: para si, em si)",
  P: "voz passiva (o sujeito recebe a ação)",
  D: "voz média depoente (forma média, sentido ativo)",
  O: "voz passiva depoente (forma passiva, sentido ativo)",
  N: "voz média/passiva depoente",
  E: "voz média ou passiva",
  Q: "voz impessoal ativa",
  X: "",
};
const GRK_MOOD: Record<string, string> = {
  I: "indicativo (fato afirmado)",
  S: "subjuntivo (possibilidade/propósito: “para que…”) ",
  O: "optativo (desejo: “que assim seja”)",
  M: "imperativo (ordem)",
  N: "infinitivo (“fazer”)",
  P: "particípio (“fazendo / o que faz”)",
};
const GRK_CASE: Record<string, string> = {
  N: "nominativo (sujeito: quem faz/é)",
  G: "genitivo (posse/origem: “de”)",
  D: "dativo (a quem/para quem, ou meio)",
  A: "acusativo (objeto: quem recebe a ação)",
  V: "vocativo (chamamento direto)",
};

function decodeGreek(word: TargumWord): WordLesson {
  const morph = (word[4] || "").toUpperCase();
  const details: string[] = [];
  if (morph.startsWith("V-")) {
    const code = morph.slice(2);
    const tense = GRK_TENSE[code[0]] || GRK_TENSE.X;
    const voice = GRK_VOICE[code[1]] || "";
    const mood = GRK_MOOD[code[2]] || "";
    if (voice) details.push(voice);
    if (mood) details.push(mood.trim());
    const tail = code.slice(4); // 3S, NSM...
    const person = tail.match(/^([123])([SP])$/);
    const part = tail.match(/^([NGDAV])([SP])([MFN])$/);
    let who = "";
    if (person) who = `${PERSON[person[1]]} do ${person[2] === "S" ? "singular" : "plural"}`;
    if (part) details.push(`${GRK_CASE[part[1]]}, ${part[2] === "S" ? "singular" : "plural"} ${part[3] === "M" ? "masculino" : part[3] === "F" ? "feminino" : "neutro"}`);
    return {
      headline: `Verbo — ${tense.name}${who ? `, ${who}` : ""}`,
      meaning: tense.meaning,
      details,
      isVerb: true,
      tenseLabel: tense.name,
      tenseKind: tense.kind,
    };
  }
  const nounLike = morph.match(/^([NATDPCR])[- ]?([NGDAV])([SP])([MFN])/);
  const classes: Record<string, [string, string]> = {
    N: ["Substantivo", "Nomeia pessoa, coisa ou ideia; o caso mostra o papel dele na frase."],
    A: ["Adjetivo", "Qualifica o substantivo e concorda com ele."],
    T: ["Artigo definido", "O “o/a” do grego — quando falta, o nome pode ganhar força de qualidade/natureza."],
    D: ["Pronome demonstrativo", "“Este/esse” — aponta para algo no texto."],
    P: ["Pronome pessoal", "“Eu/tu/ele/nós/vós/eles” no original."],
    C: ["Pronome recíproco", "“Uns aos outros”."],
    R: ["Pronome relativo", "“Que/o qual” — liga a explicação ao nome anterior."],
  };
  if (nounLike && classes[nounLike[1]]) {
    const [h, m] = classes[nounLike[1]];
    details.push(`${GRK_CASE[nounLike[2]]}, ${nounLike[3] === "S" ? "singular" : "plural"} ${nounLike[4] === "M" ? "masculino" : nounLike[4] === "F" ? "feminino" : "neutro"}`);
    if (morph.includes("-T")) details.push("título/nome divino");
    if (morph.includes("-L")) details.push("nome de lugar");
    if (morph.includes("-P")) details.push("nome de pessoa");
    return { headline: h, meaning: m, details, isVerb: false };
  }
  if (morph.startsWith("PREP")) return { headline: "Preposição", meaning: "Liga a palavra seguinte à frase; com o caso dela, mostra direção, origem ou companhia.", details, isVerb: false };
  if (morph.startsWith("CONJ")) return { headline: "Conjunção", meaning: "Liga orações ou palavras (“e”, “mas”, “pois”, “portanto”…).", details, isVerb: false };
  if (morph.startsWith("ADV")) return { headline: "Advérbio", meaning: "Modifica o verbo ou a frase: como, quando, onde ou quanto.", details, isVerb: false };
  if (morph.startsWith("PRT")) return { headline: "Partícula", meaning: "Palavrinha de função: negação, pergunta ou ênfase no original.", details, isVerb: false };
  if (morph.startsWith("INJ")) return { headline: "Interjeição", meaning: "Expressão de emoção/atenção no original.", details, isVerb: false };
  if (morph.startsWith("ARAM")) return { headline: "Palavra aramaica", meaning: "Termo em aramaico dentro do texto grego, como foi falado.", details, isVerb: false };
  if (morph.startsWith("HEB")) return { headline: "Palavra hebraica", meaning: "Termo em hebraico dentro do texto grego.", details, isVerb: false };
  return { headline: "Palavra do original", meaning: "", details, isVerb: false };
}

/** Aula curta da palavra tocada (camada 1). */
export function wordLesson(word: TargumWord, lang: string): WordLesson {
  return lang === "hbo" || (word[3] || "").startsWith("H")
    ? decodeHebrew(word)
    : decodeGreek(word);
}

export interface VerseGrammar {
  lines: { label: string; text: string }[];
}

/**
 * Gramática do versículo (camada 2), derivada da morfologia:
 * verbos e quem age, sujeito/objeto quando o caso marca, conectivos
 * e a palavra que abre a frase (destaque pela ordem).
 */
export function verseGrammar(verse: TargumVerse, lang: string): VerseGrammar {
  const lines: { label: string; text: string }[] = [];
  const words = verse.w;
  const lessons = words.map((w) => wordLesson(w, lang));

  const verbs = words
    .map((w, i) => ({ w, lesson: lessons[i] }))
    .filter((x) => x.lesson.isVerb);
  if (verbs.length > 0) {
    lines.push({
      label: verbs.length === 1 ? "Ação" : "Ações",
      text: verbs
        .map(({ w, lesson }) => `${w[1]} (${w[0]}) — ${lesson.headline.replace("Verbo — ", "")}`)
        .join("; "),
    });
  } else {
    lines.push({
      label: "Sem verbo",
      text: "O original não traz verbo aqui — é uma afirmação seca, como “o SENHOR, meu pastor”. O “é” entra na tradução.",
    });
  }

  // Grego: caso marca sujeito/objeto. Hebraico: marcador et + sufixos.
  const subjects: string[] = [];
  const objects: string[] = [];
  words.forEach((w, i) => {
    const morph = (w[4] || "").toUpperCase();
    const m = morph.match(/^[NATD]-?([NGDAV])[SP][MFN]/);
    if (m?.[1] === "N") subjects.push(`${w[1]} (${w[0]})`);
    if (m?.[1] === "A") objects.push(`${w[1]} (${w[0]})`);
    if (morph.replace(/^H/, "").split("/").includes("To")) {
      const next = words[i + 1];
      if (next) objects.push(`${next[1]} (${next[0]})`);
    }
  });
  if (subjects.length) lines.push({ label: "Quem faz / é", text: [...new Set(subjects)].join(", ") });
  if (objects.length) lines.push({ label: "Quem recebe", text: [...new Set(objects)].join(", ") });

  const connectors = words.filter((w, i) =>
    /conjun|conectiv|subordin/i.test(lessons[i].headline) ||
    (w[4] || "").replace(/^H/, "").split("/").some((p) => p === "c" || p === "Tc"),
  );
  if (connectors.length) {
    lines.push({
      label: "Ligações",
      text: connectors.map((w) => `${w[1]} (${w[0]})`).join(", ") +
        " — conectivos que amarram esta frase ao que vem antes/depois.",
    });
  }

  const first = words[0];
  if (first) {
    lines.push({
      label: "Ordem",
      text: `A frase abre com ${first[1]} (${first[0]}) — no ${lang === "hbo" ? "hebraico" : "grego"}, o que vem na frente costuma carregar o destaque.`,
    });
  }
  return { lines };
}

export interface ChapterTenses {
  counts: { label: string; kind: NonNullable<WordLesson["tenseKind"]>; count: number }[];
  /** Por versículo: rótulos dos verbos, na ordem. */
  perVerse: { verse: number; labels: string[] }[];
  reading: string;
}

/** Tempos verbais do capítulo inteiro (camada 6). */
export function chapterTenses(verses: TargumVerse[], lang: string): ChapterTenses {
  const counter = new Map<string, { kind: NonNullable<WordLesson["tenseKind"]>; count: number }>();
  const perVerse: { verse: number; labels: string[] }[] = [];
  for (const verse of verses) {
    if (verse.v === 0) continue;
    const labels: string[] = [];
    for (const w of verse.w) {
      const lesson = wordLesson(w, lang);
      if (!lesson.isVerb || !lesson.tenseLabel || !lesson.tenseKind) continue;
      labels.push(lesson.tenseLabel);
      const cur = counter.get(lesson.tenseLabel) || { kind: lesson.tenseKind, count: 0 };
      cur.count++;
      counter.set(lesson.tenseLabel, cur);
    }
    if (labels.length) perVerse.push({ verse: verse.v, labels });
  }
  const counts = [...counter.entries()]
    .map(([label, v]) => ({ label, kind: v.kind, count: v.count }))
    .sort((a, b) => b.count - a.count);
  const byKind = (k: string) => counts.filter((c) => c.kind === k).reduce((s, c) => s + c.count, 0);
  const parts: string[] = [];
  if (byKind("passado")) parts.push(`${byKind("passado")} verbos narram o que já aconteceu`);
  if (byKind("presente")) parts.push(`${byKind("presente")} mostram ação em curso ou verdade contínua`);
  if (byKind("futuro")) parts.push(`${byKind("futuro")} apontam para frente (promessa, consequência ou instrução)`);
  if (byKind("ordem")) parts.push(`${byKind("ordem")} são ordem/desejo direto`);
  const reading = parts.length
    ? `Leitura do capítulo: ${parts.join("; ")}.`
    : "Capítulo sem verbos marcados na morfologia.";
  return { counts, perVerse, reading };
}

/** Entrada do índice léxico: [lema, translit, ocorrências, refs, raiz, família] */
export type LexEntry = [
  string,
  string,
  number,
  [number, number, number][],
  string,
  [string, string, string, number][],
];

const lexCache = new Map<string, Promise<Record<string, LexEntry>>>();

/** Concordância + raiz/família (camadas 3 e 4), do índice estático. */
export function loadLexEntry(strong: string): Promise<LexEntry | null> {
  const m = strong.match(/^([HG])(\d+)/);
  if (!m) return Promise.resolve(null);
  const chunk = `${m[1].toLowerCase()}${String(Math.floor(Number(m[2]) / 100)).padStart(2, "0")}`;
  let pending = lexCache.get(chunk);
  if (!pending) {
    pending = fetch(`/targum/lex/${chunk}.json`).then(async (res) => {
      if (!res.ok) throw new Error(`léxico ${res.status}`);
      return (await res.json()) as Record<string, LexEntry>;
    });
    pending.catch(() => lexCache.delete(chunk));
    lexCache.set(chunk, pending);
  }
  return pending.then((data) => data[strong] ?? null).catch(() => null);
}

const occCache = new Map<string, Promise<Record<string, number[]>>>();

/**
 * Todas as referências (versículos únicos) de uma palavra frequente.
 * O índice léxico guarda só as 48 primeiras para não pesar a leitura;
 * a concordância completa vive em /targum/occ/<prefixo>.json (só
 * palavras com mais de 48 versículos, refs achatadas [livro,cap,vers,…])
 * e é baixada sob demanda ao abrir o modal "onde mais aparece" —
 * o maior pedaço tem ~34 KB gzip ('et, 10.946 ocorrências em 6.753
 * versículos). Retorna null quando a palavra não está lá (as refs do
 * léxico já são todas).
 */
export function loadOccRefs(
  strong: string,
): Promise<[number, number, number][] | null> {
  const m = strong.match(/^([HG])(\d+)/);
  if (!m) return Promise.resolve(null);
  const chunk = `${m[1].toLowerCase()}${String(Math.floor(Number(m[2]) / 100)).padStart(2, "0")}`;
  let pending = occCache.get(chunk);
  if (!pending) {
    pending = fetch(`/targum/occ/${chunk}.json`).then(async (res) => {
      // 404 = nenhum arquivo completo nesta faixa (palavras curtas já
      // têm todas as refs no léxico). Outro erro é falha de download e
      // sobe para a tela mostrar erro + tentar de novo — nunca tratar
      // as 48 primeiras como se fossem todas.
      if (res.status === 404) return {} as Record<string, number[]>;
      if (!res.ok) throw new Error(`ocorrências ${res.status}`);
      return (await res.json()) as Record<string, number[]>;
    });
    pending.catch(() => occCache.delete(chunk));
    occCache.set(chunk, pending);
  }
  return pending.then((data) => {
    const flat = data[strong];
    if (!flat) return null;
    const refs: [number, number, number][] = [];
    for (let i = 0; i + 2 < flat.length; i += 3) {
      refs.push([flat[i], flat[i + 1], flat[i + 2]]);
    }
    return refs;
  });
}
