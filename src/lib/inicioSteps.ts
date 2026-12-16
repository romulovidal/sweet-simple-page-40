/**
 * Passos de navegação do Início, codificados na URL de /
 * (ver useStepHistory):
 *
 *   /                    aba Hoje (raiz)
 *   /?tab=comunidade     aba Comunidade
 *
 * Decisão (app nativo): Hoje é a raiz e Comunidade é um passo acima
 * dela — tocar em Comunidade empilha, voltar cai no Hoje (nunca sai do
 * app), e tocar na aba Hoje estando na Comunidade é o mesmo gesto de
 * voltar. O link de push /?tab=comunidade continua valendo e semeia
 * [Hoje, Comunidade] na entrada.
 */

export type InicioStep = { kind: "hoje" } | { kind: "comunidade" };

export const hojeStep = (): InicioStep => ({ kind: "hoje" });
export const comunidadeStep = (): InicioStep => ({ kind: "comunidade" });

export function parseInicioStep(search: URLSearchParams): InicioStep {
  return search.get("tab") === "comunidade" ? comunidadeStep() : hojeStep();
}

export function serializeInicioStep(step: InicioStep): string {
  const params = new URLSearchParams();
  if (step.kind === "comunidade") params.set("tab", "comunidade");
  return params.toString();
}

export function seedChainForInicioStep(step: InicioStep): InicioStep[] {
  return step.kind === "comunidade"
    ? [hojeStep(), comunidadeStep()]
    : [hojeStep()];
}
