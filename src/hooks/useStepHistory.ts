import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * useStepHistory — cada passo interno de uma tela vira um passo de
 * histórico com URL própria (generaliza o padrão do AdminPanel, que
 * espelha as telas no history, mas com a URL refletindo o passo).
 *
 * A URL é a fonte da verdade: o passo atual é derivado da query string
 * (parse), avançar empilha uma entrada nova (push via navigate) e o
 * voltar do celular/navegador — ou o botão interno, que chama back() —
 * anda exatamente um passo. Recarregar a página num passo fundo reabre
 * naquele passo, porque ele está na URL.
 *
 * Uso:
 *   const { step, go, goChain, seed, replace, back, locationState } =
 *     useStepHistory({ parse, serialize });
 *
 * - parse(search): query string -> passo (passo-raiz quando vazia).
 * - serialize(step): passo -> query string sem "?" ("" para a raiz).
 * - go(step): avança um passo (push). No-op se já estiver nele.
 * - goChain(steps): avança vários passos de uma vez, empilhando cada um
 *   (ex.: banner abre estudo+leitor; voltar fecha o leitor e cai no estudo).
 * - seed(chain): semeia a pilha pai->filho de um deep-link: substitui a
 *   entrada atual pelo primeiro passo da cadeia (replace) e empilha os
 *   demais. A entrada final recebe state { __stepSeeded: true } para não
 *   semear de novo ao recarregar.
 * - replace(step, state?): troca o passo atual sem empilhar.
 * - back(): history.back() — o botão interno de voltar é o mesmo gesto
 *   que o voltar do sistema.
 * - locationState: state da entrada atual (ex.: flag de deep-link).
 *
 * Overlays transitórios (menu, diálogo) continuam com useBackHandler,
 * que empilha uma sentinela acima do passo atual: o primeiro voltar
 * fecha o overlay, o próximo anda o passo. Não misturar os dois no
 * mesmo elemento.
 */

export interface StepHistoryOptions<Step> {
  parse: (search: URLSearchParams) => Step;
  serialize: (step: Step) => string;
}

export function useStepHistory<Step>({ parse, serialize }: StepHistoryOptions<Step>) {
  const location = useLocation();
  const navigate = useNavigate();

  const step = useMemo(
    () => parse(new URLSearchParams(location.search)),
    // parse é esperado estável (função pura fora do componente)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location.search],
  );

  const toSearch = useCallback(
    (next: Step) => {
      const qs = serialize(next);
      return qs ? `?${qs}` : "";
    },
    [serialize],
  );

  const go = useCallback(
    (next: Step, state?: unknown) => {
      if (serialize(next) === serialize(step)) return;
      navigate(
        { pathname: location.pathname, search: toSearch(next) },
        state !== undefined ? { state } : undefined,
      );
    },
    [navigate, location.pathname, serialize, step, toSearch],
  );

  const goChain = useCallback(
    (steps: Step[]) => {
      // navigate empilha sincronicamente no history; cada passo da cadeia
      // vira uma entrada, mesmo com o React agrupando as renderizações.
      steps.forEach((next) => {
        navigate({ pathname: location.pathname, search: toSearch(next) });
      });
    },
    [navigate, location.pathname, toSearch],
  );

  const replace = useCallback(
    (next: Step, state?: unknown) => {
      navigate(
        { pathname: location.pathname, search: toSearch(next) },
        { replace: true, state },
      );
    },
    [navigate, location.pathname, toSearch],
  );

  const seed = useCallback(
    (chain: Step[]) => {
      if (chain.length === 0) return;
      chain.forEach((next, index) => {
        const isLast = index === chain.length - 1;
        navigate(
          { pathname: location.pathname, search: toSearch(next) },
          {
            replace: index === 0,
            state: isLast ? { __stepSeeded: true } : undefined,
          },
        );
      });
    },
    [navigate, location.pathname, toSearch],
  );

  const back = useCallback(() => {
    window.history.back();
  }, []);

  return {
    step,
    go,
    goChain,
    seed,
    replace,
    back,
    locationState: location.state as Record<string, unknown> | null,
  };
}
