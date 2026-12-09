import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { AssistantPage } from "./components/assistant/AssistantPage";
import { LoginPage } from "./components/auth/LoginPage";
import { StockCountPage } from "./components/count/StockCountPage";
import { DashboardPage } from "./components/dashboard/DashboardPage";
import { OcrIntakePage } from "./components/intake/OcrIntakePage";
import { InventoryTablePage } from "./components/inventory/InventoryTablePage";
import { AppShell } from "./components/layout/AppShell";
import { ManualIntakePage } from "./components/manual-intake/ManualIntakePage";
import { SoakPage } from "./components/soak/SoakPage";
import { useAppRoute } from "./lib/router";
import { useInventoryStore } from "./lib/store";

export default function App() {
  const [route, navigate] = useAppRoute();
  const authStatus = useInventoryStore((s) => s.authStatus);
  const checkAuth = useInventoryStore((s) => s.checkAuth);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  if (authStatus === "loading") {
    return (
      <div className="min-h-screen bg-[#f8f6f0] text-stone-900 flex flex-col items-center justify-center px-4">
        <div className="text-center space-y-3">
          <div className="text-lg font-semibold tracking-[0.14em] text-[#253b33]">
            農圃飯店
          </div>
          <div className="flex items-center justify-center gap-2 text-xs text-stone-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#253b33]" aria-hidden="true" />
            <span>正在驗證登入狀態…</span>
          </div>
        </div>
      </div>
    );
  }

  if (authStatus !== "authenticated") {
    return <LoginPage />;
  }

  const renderPage = () => {
    switch (route) {
      case "/":
        return <DashboardPage onNavigate={navigate} />;
      case "/inventory":
        return <InventoryTablePage />;
      case "/intake":
        return <OcrIntakePage onNavigate={navigate} />;
      case "/manual-intake":
        return <ManualIntakePage onNavigate={navigate} />;
      case "/soak":
        return <SoakPage onNavigate={navigate} />;
      case "/count":
        return <StockCountPage onNavigate={navigate} />;
      case "/assistant":
        return <AssistantPage />;
    }
  };

  return (
    <AppShell currentRoute={route} onNavigate={navigate}>
      {renderPage()}
    </AppShell>
  );
}
