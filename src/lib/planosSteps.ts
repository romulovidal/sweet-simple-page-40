/**
 * Passos de navegação dos Planos de Leitura, codificados na URL de
 * /planos (ver useStepHistory):
 *
 *   /planos                                   lista de planos
 *   /planos?plano=<id>                        plano aberto (lista de dias)
 *   /planos?plano=<id>&dia=<n>                dia aberto (leituras do dia)
 *   /planos?plano=<id>&dia=<n>&leitura=<i>    leitura i do dia (0-based)
 *
 * Voltar anda leitura -> dia -> plano -> lista, um passo por gesto.
 * "Próximo" dentro do dia troca a leitura com replace (mesmo passo de
 * leitura), para o voltar cair sempre no dia, sem desfazer leitura a
 * leitura — mesmo desenho do capítulo anterior/próximo na Bíblia.
 */

export type PlanosStep =
  | { kind: "lista" }
  | { kind: "plano"; planoId: string }
  | { kind: "dia"; planoId: string; dia: number }
  | { kind: "leitura"; planoId: string; dia: number; leitura: number };

export const listaPlanosStep = (): PlanosStep => ({ kind: "lista" });

export const planoStep = (planoId: string): PlanosStep => ({
  kind: "plano",
  planoId,
});

export const diaStep = (planoId: string, dia: number): PlanosStep => ({
  kind: "dia",
  planoId,
  dia,
});

export const leituraStep = (
  planoId: string,
  dia: number,
  leitura: number,
): PlanosStep => ({ kind: "leitura", planoId, dia, leitura });

function parsePositiveInt(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseNonNegativeInt(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function parsePlanosStep(search: URLSearchParams): PlanosStep {
  const planoId = search.get("plano")?.trim();
  if (!planoId) return listaPlanosStep();
  const dia = parsePositiveInt(search.get("dia"));
  if (dia === null) return planoStep(planoId);
  const leitura = parseNonNegativeInt(search.get("leitura"));
  if (leitura === null) return diaStep(planoId, dia);
  return leituraStep(planoId, dia, leitura);
}

export function serializePlanosStep(step: PlanosStep): string {
  const params = new URLSearchParams();
  if (step.kind !== "lista") {
    params.set("plano", step.planoId);
    if (step.kind === "dia" || step.kind === "leitura") {
      params.set("dia", String(step.dia));
    }
    if (step.kind === "leitura") {
      params.set("leitura", String(step.leitura));
    }
  }
  return params.toString();
}

/**
 * Cadeia pai->filho para semear a pilha quando a pessoa cai direto num
 * passo fundo (URL copiada/recarregar) ou quando /planos abre no plano
 * salvo: lista -> plano -> dia -> leitura.
 */
export function seedChainForPlanosStep(step: PlanosStep): PlanosStep[] {
  if (step.kind === "lista") return [listaPlanosStep()];
  const chain: PlanosStep[] = [listaPlanosStep(), planoStep(step.planoId)];
  if (step.kind === "dia" || step.kind === "leitura") {
    chain.push(diaStep(step.planoId, step.dia));
  }
  if (step.kind === "leitura") {
    chain.push(leituraStep(step.planoId, step.dia, step.leitura));
  }
  return chain;
}
