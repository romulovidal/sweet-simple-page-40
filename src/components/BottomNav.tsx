import { LayoutDashboard, Book, Library, Rocket, UserRound } from "lucide-react";
import { NavLink } from "react-router-dom";
import ThemeToggleFloat from "@/components/ThemeToggleFloat";
import { useTabNavigation } from "@/hooks/useTabNavigation";

const TAB_ICONS: Record<string, typeof LayoutDashboard> = {
  "/": LayoutDashboard,
  "/biblia": Book,
  "/planos": Library,
  "/descubra": Rocket,
  "/perfil": UserRound,
};

/**
 * Menu inferior — aba é raiz, como app nativo (fatia 6): trocar de aba
 * usa replace (voltar não desfaz trocas de aba), tocar na aba atual
 * fundo volta à raiz dela sem remontar nem apagar estado, já na raiz
 * rola ao topo. Gesto em useTabNavigation; regras em
 * src/lib/tabNavigation.ts. A aba ativa inclui os passos fundos dela
 * (ex.: Explore aceso na Biblioteca/Harpa/Cânticos).
 */
const BottomNav = () => {
  const { tabs, currentTab, handleTabClick } = useTabNavigation();

  return (
    <nav className="bottom-nav fixed bottom-0 left-0 right-0 z-50 bg-[hsl(var(--dark-card))] border-t border-[hsl(var(--dark-card-hover))] safe-area-bottom">
      <div className="flex items-center justify-around max-w-6xl mx-auto h-16 lg:px-8">
        {tabs.map((tab) => {
          const Icon = TAB_ICONS[tab.to];
          const isActive = currentTab?.to === tab.to;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === "/"}
              data-tour={tab.tour}
              onClick={(e) => handleTabClick(tab, e)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1.5 transition-colors ${
                isActive ? "text-amber-600 dark:text-amber-400" : "text-[hsl(var(--dark-muted))]"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{tab.label}</span>
            </NavLink>
          );
        })}
        <ThemeToggleFloat />
      </div>
    </nav>
  );
};

export default BottomNav;
