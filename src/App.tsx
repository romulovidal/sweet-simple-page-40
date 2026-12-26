import AskBibleFloat from "@/components/AskBibleFloat";
import AskBible from "@/components/AskBible";
import { useAppFeatures } from "@/hooks/useAppFeatures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import BottomNav from "@/components/BottomNav";
import DesktopSidebar from "@/components/DesktopSidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import OfflineSyncBootstrap from "@/components/OfflineSyncBootstrap";
import ScrollToTop from "@/components/ScrollToTop";
import InstallPrompt from "@/components/InstallPrompt";
import AdminInstallPrompt from "@/components/AdminInstallPrompt";
import UpdatePrompt from "@/components/UpdatePrompt";
import PushPermissionPrompt from "@/components/PushPermissionPrompt";
import PushNotificationViewer from "@/components/PushNotificationViewer";
import PageTransition from "@/components/PageTransition";
import AppTour from "@/components/AppTour";
import Onboarding from "@/components/Onboarding";
import { useManifestSwap } from "@/hooks/useManifestSwap";
import { useDailyOpenTracker } from "@/hooks/useDailyOpenTracker";
import { useEffect } from "react";
import { trackPageView } from "@/lib/analytics";
import HomePage from "@/pages/HomePage";
import BiblePage from "@/pages/BiblePage";
import PlansPage from "@/pages/PlansPage";
import DiscoverPage from "@/pages/DiscoverPage";
import ProfilePage from "@/pages/ProfilePage";
import AdminPage from "@/pages/AdminPage";
import AtisPage from "@/pages/AtisPage";
import AppLanding from "@/pages/AppLanding";
import ManualPage from "@/pages/ManualPage";
import HarpaPage from "@/pages/HarpaPage";
import CanticosPage from "@/pages/CanticosPage";
import VerseShareRedirect from "@/pages/VerseShareRedirect";
import EstudoShareRedirect from "@/pages/EstudoShareRedirect";
import CultoShareRedirect from "@/pages/CultoShareRedirect";
import AdminCultoSelectionsPage from "@/pages/AdminCultoSelectionsPage";
import PrivacyPage from "@/pages/PrivacyPage";
import FontesPage from "@/pages/FontesPage";
import TermsPage from "@/pages/TermsPage";
import BatismoPage from "@/pages/BatismoPage";
import BatismoInscricaoPage from "@/pages/BatismoInscricaoPage";
import BatismoCursoPage from "@/pages/BatismoCursoPage";
import BatismoLicaoPage from "@/pages/BatismoLicaoPage";
import BatismoTentativaPage from "@/pages/BatismoTentativaPage";
import BatismoCertificadoPage from "@/pages/BatismoCertificadoPage";
import ValidarCertificadoPage from "@/pages/ValidarCertificadoPage";
import CertificadoPdfRedirect from "@/pages/CertificadoPdfRedirect";
import RevistasPage from "@/pages/RevistasPage";
import NotFound from "@/pages/NotFound";
import RootRoute from "@/routes/index";

const queryClient = new QueryClient();

const AppContent = () => {
  const location = useLocation();
  const { features } = useAppFeatures();
  const isAdminSurface = location.pathname.startsWith("/admin") || location.pathname.startsWith("/atis");
  const isLanding = location.pathname === "/app" || location.pathname === "/manual";
  const resetKey = (location.state as any)?.reset || 0;
  const routesKey =
    (location.pathname.startsWith("/harpa")
      ? "/harpa"
      : location.pathname.startsWith("/canticos")
        ? "/canticos"
        : location.pathname) + resetKey;
  const isMobile = useIsMobile();
  const showChrome = !isAdminSurface && !isLanding;
  const showSidebar = showChrome && isMobile === false;
  const showBottomNav = showChrome && isMobile !== false;

  useManifestSwap();
  useDailyOpenTracker();

  useEffect(() => {
    if (isAdminSurface) return;
    trackPageView(location.pathname);
  }, [location.pathname, isAdminSurface]);

  // Cara de app nativo: o menu do sistema (botão direito no desktop)
  // nunca aparece em lugar nenhum — os menus são os do próprio app.
  useEffect(() => {
    const blockMenu = (e: MouseEvent) => e.preventDefault();
    document.addEventListener("contextmenu", blockMenu);
    return () => document.removeEventListener("contextmenu", blockMenu);
  }, []);

  return (
    <div className={isAdminSurface || isLanding ? "min-h-screen" : `min-h-screen ${showSidebar ? "lg:pl-64" : ""}`}>
      <div className="app-ambient-bg" aria-hidden="true" />
      {showSidebar && <DesktopSidebar />}
      <div className={isAdminSurface || isLanding ? "" : "max-w-6xl mx-auto relative lg:px-8"}>
        <ScrollToTop />
        <AnimatePresence mode="wait">
          <Routes location={location} key={routesKey}>
            <Route path="/setup-status" element={<RootRoute />} />
            <Route path="/" element={<PageTransition><HomePage /></PageTransition>} />
            <Route path="/biblia" element={<PageTransition><BiblePage /></PageTransition>} />
            <Route path="/planos" element={<PageTransition><PlansPage /></PageTransition>} />
            <Route path="/descubra" element={<PageTransition><DiscoverPage /></PageTransition>} />
            <Route path="/perfil" element={<PageTransition><ProfilePage /></PageTransition>} />
            <Route path="/manual" element={<PageTransition><ManualPage /></PageTransition>} />
            <Route path="/harpa" element={<PageTransition><HarpaPage /></PageTransition>} />
            <Route path="/harpa/culto/:cultoId" element={<PageTransition><HarpaPage /></PageTransition>} />
            <Route path="/harpa/:number" element={<PageTransition><HarpaPage /></PageTransition>} />
            <Route path="/canticos" element={<PageTransition><CanticosPage /></PageTransition>} />
            <Route path="/canticos/:numero" element={<PageTransition><CanticosPage /></PageTransition>} />
            <Route path="/v/:slug" element={<VerseShareRedirect />} />
            <Route path="/e/:slug" element={<EstudoShareRedirect />} />
            <Route path="/c/:slug" element={<CultoShareRedirect />} />
            <Route path="/fontes" element={<PageTransition><FontesPage /></PageTransition>} />
            <Route path="/privacidade" element={<PageTransition><PrivacyPage /></PageTransition>} />
            <Route path="/termos" element={<PageTransition><TermsPage /></PageTransition>} />
            <Route path="/batismo" element={<PageTransition><BatismoPage /></PageTransition>} />
            <Route path="/batismo/inscricao" element={<PageTransition><BatismoInscricaoPage /></PageTransition>} />
            <Route path="/batismo/curso" element={<PageTransition><BatismoCursoPage /></PageTransition>} />
            <Route path="/batismo/licao/:ordem" element={<PageTransition><BatismoLicaoPage /></PageTransition>} />
            <Route path="/batismo/exercicio/:ordem" element={<PageTransition><BatismoTentativaPage modo="exercicio" /></PageTransition>} />
            <Route path="/batismo/prova-final" element={<PageTransition><BatismoTentativaPage modo="prova" /></PageTransition>} />
            <Route path="/batismo/certificado" element={<PageTransition><BatismoCertificadoPage /></PageTransition>} />
            <Route path="/validar-certificado" element={<PageTransition><ValidarCertificadoPage /></PageTransition>} />
            <Route path="/certificado/:codigo" element={<CertificadoPdfRedirect />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/atis" element={<AtisPage />} />
            <Route path="/atis/destinatarios" element={<AtisPage />} />
            <Route path="/atis/aniversariantes" element={<AtisPage />} />
            <Route path="/atis/conexao" element={<AtisPage />} />
            <Route path="/atis/configuracoes" element={<AtisPage />} />
            <Route path="/atis/enviar" element={<AtisPage />} />
            <Route path="/atis/automacoes" element={<AtisPage />} />
            <Route path="/atis/historico" element={<AtisPage />} />
            <Route path="/admin/cultos" element={<AdminCultoSelectionsPage />} />
            <Route path="/estudos/revistas" element={<PageTransition><RevistasPage /></PageTransition>} />
            <Route path="/app" element={<AppLanding />} />
            <Route path="*" element={<PageTransition><NotFound /></PageTransition>} />
          </Routes>
        </AnimatePresence>
      </div>
      {isAdminSurface ? <AdminInstallPrompt /> : !isLanding && <InstallPrompt />}
      <UpdatePrompt />
      {!isAdminSurface && !isLanding && <PushPermissionPrompt />}
      {!isAdminSurface && !isLanding && <AskBible enabled={features.ask_bible} showButton={false} />}
      {!isAdminSurface && !isLanding && <AskBibleFloat />}
      {showBottomNav && <BottomNav />}
      {!isAdminSurface && !isLanding && <AppTour />}
      <PushNotificationViewer />
      <Onboarding />
    </div>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <OfflineSyncBootstrap />
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;