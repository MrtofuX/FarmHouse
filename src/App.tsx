import { AssistantPage } from "./components/assistant/AssistantPage";
import { StockCountPage } from "./components/count/StockCountPage";
import { DashboardPage } from "./components/dashboard/DashboardPage";
import { OcrIntakePage } from "./components/intake/OcrIntakePage";
import { AppShell } from "./components/layout/AppShell";
import { ManualIntakePage } from "./components/manual-intake/ManualIntakePage";
import { SoakPage } from "./components/soak/SoakPage";
import { useAppRoute } from "./lib/router";

export default function App() {
  const [route, navigate] = useAppRoute();

  const renderPage = () => {
    switch (route) {
      case "/":
        return <DashboardPage onNavigate={navigate} />;
      case "/intake":
        return <OcrIntakePage />;
      case "/manual-intake":
        return <ManualIntakePage />;
      case "/soak":
        return <SoakPage />;
      case "/count":
        return <StockCountPage />;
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
