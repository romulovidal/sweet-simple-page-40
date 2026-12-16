import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { observeTabLocation, currentHistoryIdx } from "@/lib/tabNavigation";

/**
 * ScrollManager (fatia 6) — rolagem como app nativo.
 *
 * Antes: toda troca de rota voltava ao topo, e o voltar perdia a
 * posição da lista. Agora:
 * - A posição de rolagem é guardada por entrada de histórico
 *   (location.key, único por entrada no react-router), salva ao rolar.
 * - Avanço (PUSH): abre no topo — passo novo, tela nova. (A descida ao
 *   versículo na leitura e demais scrolls próprios das telas rodam
 *   depois e têm a palavra final.)
 * - Retorno (POP, voltar do celular/navegador ou botão interno):
 *   restaura a posição guardada daquela entrada — lista da Harpa,
 *   pasta da Biblioteca, capítulos/livros da Bíblia voltam onde
 *   estavam. Entrada nunca visitada (pai semeado de deep-link) abre
 *   no topo. A restauração tenta de novo por alguns instantes porque
 *   a lista pode ainda estar carregando/animando (AnimatePresence);
 *   toque ou roda do mouse da pessoa cancela a tentativa.
 * - Replace: mantém a posição (troca de filtro, próximo capítulo com
 *   descida própria, troca de aba — que rola ao topo no próprio gesto,
 *   ver useTabNavigation), exceto quando o pathname muda (ex.: próximo
 *   hino /harpa/1 -> /harpa/2), que abre no topo como antes.
 *
 * Também observa as raízes de aba para o useTabNavigation medir a
 * profundidade dentro da aba (ver src/lib/tabNavigation.ts).
 *
 * O nome do componente/arquivo foi mantido (ScrollToTop) para o App
 * não mudar; o comportamento é o de um gerenciador de rolagem.
 */

const scrollByEntryKey = new Map<string, number>();
const RESTORE_DELAYS_MS = [0, 60, 180, 400, 800];

const ScrollToTop = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const currentKeyRef = useRef(location.key);
  const firstEntryRef = useRef(true);
  const prevPathnameRef = useRef(location.pathname);

  // Guarda a rolagem da entrada atual ao rolar + desliga a restauração
  // nativa do navegador, que brigaria com esta.
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        scrollByEntryKey.set(currentKeyRef.current, window.scrollY);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    observeTabLocation(location.pathname, location.search, currentHistoryIdx());
    currentKeyRef.current = location.key;
    const prevPathname = prevPathnameRef.current;
    prevPathnameRef.current = location.pathname;

    // Primeira entrada (abertura do app/deep-link): não mexe — quem
    // desce ao versículo/conteúdo é a própria tela.
    if (firstEntryRef.current) {
      firstEntryRef.current = false;
      return;
    }

    if (navigationType === "POP") {
      const saved = scrollByEntryKey.get(location.key);
      if (saved === undefined) {
        // Pai semeado nunca visitado: abre no topo.
        window.scrollTo({ top: 0, left: 0 });
        return;
      }
      let cancelled = false;
      const cancel = () => {
        cancelled = true;
      };
      window.addEventListener("touchstart", cancel, { passive: true, once: true });
      window.addEventListener("wheel", cancel, { passive: true, once: true });
      const timers = RESTORE_DELAYS_MS.map((delay) =>
        window.setTimeout(() => {
          if (cancelled) return;
          if (Math.abs(window.scrollY - saved) > 2) {
            window.scrollTo({ top: saved, left: 0 });
          }
        }, delay),
      );
      return () => {
        cancelled = true;
        timers.forEach((t) => window.clearTimeout(t));
        window.removeEventListener("touchstart", cancel);
        window.removeEventListener("wheel", cancel);
      };
    }

    if (navigationType === "PUSH" || prevPathname !== location.pathname) {
      window.scrollTo({ top: 0, left: 0 });
    }
    // REPLACE no mesmo pathname: mantém a posição.
  }, [location.key, location.pathname, location.search, navigationType]);

  return null;
};

export default ScrollToTop;
