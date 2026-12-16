import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { cadeiaSemeada, deveSemearPai, paiImediato } from "@/lib/voltarComPai";

/**
 * useVoltarComPai — voltar de verdade em telas de rota com hierarquia
 * declarada (fatia 8: Batismo, certificado, ATIS, cultos admin...).
 *
 * - Entrada fria (deep-link/QR/aba nova, idx 0): semeia a cadeia de
 *   pais abaixo da tela atual via history API, sem remontar nada.
 * - `voltar()` é history.back() — botão interno e voltar do sistema
 *   são o mesmo gesto, um passo de cada vez, sem loop.
 * - `voltarPara(destino)` é para botões rotulados com destino ("Voltar
 *   ao curso" no fim de uma tentativa): troca a entrada atual pelo
 *   destino com replace, sem empilhar — o voltar seguinte anda a pilha
 *   real e nunca retorna para a tela que acabou de sair.
 *
 * A cadeia é declarada da raiz ao pai imediato, ex. na lição:
 * useVoltarComPai(["/batismo", "/batismo/curso"]).
 */
export function useVoltarComPai(pais: string[]) {
  const location = useLocation();
  const navigate = useNavigate();
  const paisRef = useRef(pais);
  paisRef.current = pais;
  const semeouRef = useRef(false);

  useEffect(() => {
    if (semeouRef.current || typeof window === "undefined") return;
    const state = window.history.state as
      | { idx?: unknown; usr?: { __paiSemeado?: boolean } | null }
      | null;
    const idx = typeof state?.idx === "number" ? state.idx : undefined;
    const jaSemeado =
      state?.usr?.__paiSemeado === true ||
      (location.state as { __paiSemeado?: boolean } | null)?.__paiSemeado === true;
    if (!deveSemearPai(idx, jaSemeado, paisRef.current)) return;

    const urlAtual = location.pathname + location.search + location.hash;
    const cadeia = cadeiaSemeada(paisRef.current, urlAtual);
    cadeia.forEach((entrada, i) => {
      const routerState = {
        usr: entrada.atual ? { __paiSemeado: true } : null,
        key: `pai-${Date.now().toString(36)}-${i}`,
        idx: entrada.idx,
      };
      if (i === 0) window.history.replaceState(routerState, "", entrada.url);
      else window.history.pushState(routerState, "", entrada.url);
    });
    semeouRef.current = true;
    // Só na montagem: a cadeia declarada é estável por tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const voltar = useCallback(() => {
    const state = window.history.state as { idx?: unknown } | null;
    const idx = typeof state?.idx === "number" ? state.idx : undefined;
    if (idx === 0) {
      // Primeira entrada do app e a semeadura não rodou (ex.: state
      // trocado antes da montagem): cai no pai declarado sem empilhar,
      // nunca sai do app.
      const pai = paiImediato(paisRef.current);
      if (pai) {
        navigate(pai, { replace: true });
        return;
      }
    }
    window.history.back();
  }, [navigate]);

  const voltarPara = useCallback(
    (destino: string) => {
      navigate(destino, { replace: true });
    },
    [navigate],
  );

  return { voltar, voltarPara };
}
