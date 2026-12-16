import { useCallback, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  TABS,
  tabForPathname,
  isAtTabRoot,
  depthInTab,
  rootIdxOf,
  currentHistoryIdx,
  type TabDef,
} from "@/lib/tabNavigation";

/**
 * useTabNavigation — gesto único das abas (BottomNav e DesktopSidebar),
 * fatia 6: aba é raiz, como app nativo. Ver regras em
 * src/lib/tabNavigation.ts.
 *
 * - Trocar de aba: replace na raiz da nova aba (sem empilhar); vindo de
 *   um passo fundo, retorna primeiro à raiz da aba atual para a pilha
 *   interna dela não vazar.
 * - Tocar na aba atual fundo: volta à raiz da aba sem remontar (pop até
 *   a entrada raiz; estado da página preservado). Já na raiz: rola ao
 *   topo. Bíblia: sempre só rola ao topo (raiz reabre o continue lendo).
 */
export function useTabNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  const currentTab = tabForPathname(location.pathname);

  const scrollTop = useCallback((smooth: boolean) => {
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const handleTabClick = useCallback(
    (tab: TabDef, e: MouseEvent) => {
      // Clique com modificador abre em nova aba do navegador, como link.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();

      const idx = currentHistoryIdx();

      if (currentTab && currentTab.to === tab.to) {
        // Tocar na aba atual.
        if (tab.to === "/biblia" || isAtTabRoot(tab, location.pathname, location.search)) {
          scrollTop(true);
          return;
        }
        const depth = depthInTab(rootIdxOf(tab), idx);
        if (depth && depth > 0) {
          // Pop até a entrada raiz: mesmo gesto do voltar, um salto só,
          // sem remontar a página nem apagar o estado dela.
          window.history.go(-depth);
        } else {
          navigate(tab.to, { replace: true });
          scrollTop(false);
        }
        return;
      }

      // Trocar de aba: raiz nova substitui a raiz atual, nunca empilha.
      const goToNewTab = () => {
        navigate(tab.to, { replace: true });
        scrollTop(false);
      };
      const depth = currentTab ? depthInTab(rootIdxOf(currentTab), idx) : null;
      if (depth && depth > 0) {
        // Fundo na aba atual: primeiro retorna à raiz dela e só então
        // substitui essa entrada — os passos internos abandonados não
        // aparecem no voltar seguinte.
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.removeEventListener("popstate", finish);
          goToNewTab();
        };
        window.addEventListener("popstate", finish);
        window.history.go(-depth);
        // Rede de segurança: se o popstate não vier, troca mesmo assim.
        window.setTimeout(finish, 600);
      } else {
        goToNewTab();
      }
    },
    [currentTab, location.pathname, location.search, navigate, scrollTop],
  );

  return { tabs: TABS, currentTab, handleTabClick };
}
