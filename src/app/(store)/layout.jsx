import Header from "@/components/Header";
import Footer from "@/components/Footer";
import CartDrawer from "@/components/CartDrawer";
import FloatingCart from "@/components/FloatingCart";
import BackToTop from "@/components/BackToTop";
import FloatingContactButtons from "@/components/FloatingContactButtons";
import MobileBottomNav from "@/components/MobileBottomNav";
import { SiteSettingsProvider } from "@/components/SiteSettingsContext";
import {
  getTheme,
  getSiteSettings,
  getCategories,
  getPopupSettings,
} from "@/lib/site";
import { getLiveDiscountSessions } from "@/lib/discountSessions";
import ChatAssistant from "@/components/ChatAssistant";
import SitePopup from "@/components/SitePopup";

export default async function StoreLayout({ children }) {
  const [theme, siteSettings, categories, liveSessions, popup] =
    await Promise.all([
      getTheme(),
      getSiteSettings(),
      getCategories(),
      getLiveDiscountSessions(),
      getPopupSettings(),
    ]);

  return (
    <SiteSettingsProvider value={siteSettings}>
      <div className="min-h-screen flex flex-col">
        <Header
          theme={theme}
          categories={categories}
          liveSessions={liveSessions}
        />
        <main className="flex-1">{children}</main>
        <Footer theme={theme} />
        <MobileBottomNav categories={categories} liveSessions={liveSessions} />
        <FloatingContactButtons settings={siteSettings} />
        <FloatingCart />
        <BackToTop settings={siteSettings} />
        <CartDrawer />
        {siteSettings?.ai_assistant_enabled !== false && (
          <ChatAssistant mode="customer" />
        )}
        <SitePopup popup={popup} />
      </div>
    </SiteSettingsProvider>
  );
}
