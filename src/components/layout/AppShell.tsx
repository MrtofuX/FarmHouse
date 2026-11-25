import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Camera,
  ClipboardPlus,
  Droplets,
  LayoutDashboard,
  MessageSquare,
  RotateCcw,
  Scale,
  Settings,
  X,
} from "lucide-react";
import type { AppRoute } from "../../lib/router";
import { useInventoryStore } from "../../lib/store";

interface NavItem {
  route: AppRoute;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { route: "/", label: "總覽", shortLabel: "總覽", icon: LayoutDashboard },
  { route: "/intake", label: "影相入貨", shortLabel: "入貨", icon: Camera },
  { route: "/manual-intake", label: "手動入貨", shortLabel: "手動", icon: ClipboardPlus },
  { route: "/soak", label: "浸發", shortLabel: "浸發", icon: Droplets },
  { route: "/count", label: "盤點", shortLabel: "盤點", icon: Scale },
  { route: "/assistant", label: "AI助手", shortLabel: "AI", icon: MessageSquare },
];

interface AppShellProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

export function AppShell({ currentRoute, onNavigate, children }: AppShellProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const toastMessage = useInventoryStore((s) => s.toastMessage);
  const clearToast = useInventoryStore((s) => s.clearToast);
  const fallbackNotice = useInventoryStore((s) => s.fallbackNotice);
  const setFallbackNotice = useInventoryStore((s) => s.setFallbackNotice);
  const demoPasscode = useInventoryStore((s) => s.demoPasscode);
  const setDemoPasscode = useInventoryStore((s) => s.setDemoPasscode);
  const passcodeModalOpen = useInventoryStore((s) => s.passcodeModalOpen);
  const setPasscodeModalOpen = useInventoryStore((s) => s.setPasscodeModalOpen);
  const syncFromServer = useInventoryStore((s) => s.syncFromServer);
  const resetDemoData = useInventoryStore((s) => s.resetDemoData);
  const showToast = useInventoryStore((s) => s.showToast);

  const [passcodeDraft, setPasscodeDraft] = useState(demoPasscode);

  useEffect(() => {
    setFallbackNotice(null);
  }, [currentRoute, setFallbackNotice]);

  useEffect(() => {
    if (passcodeModalOpen) {
      setPasscodeDraft(demoPasscode);
    }
  }, [passcodeModalOpen, demoPasscode]);

  useEffect(() => {
    void syncFromServer({ force: true });

    const handleFocus = () => {
      void syncFromServer();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncFromServer();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncFromServer();
      }
    }, 8000);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [syncFromServer]);

  const activeNav = NAV_ITEMS.find((item) => item.route === currentRoute) ?? NAV_ITEMS[0];

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, route: AppRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigate(route);
  };

  const handleSavePasscode = (e: React.FormEvent) => {
    e.preventDefault();
    setDemoPasscode(passcodeDraft);
    setPasscodeModalOpen(false);
    setSettingsOpen(false);
    showToast("已更新 Demo 密碼設定");
  };

  const handleReset = async () => {
    if (isResetting) return;
    setIsResetting(true);
    try {
      const ok = await resetDemoData();
      if (ok) {
        setSettingsOpen(false);
      } else if (useInventoryStore.getState().passcodeModalOpen) {
        setPasscodeDraft(useInventoryStore.getState().demoPasscode);
        setSettingsOpen(false);
      }
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f6f0] text-stone-900 flex flex-col md:flex-row">
      {/* Desktop Sidebar (>= 768px) */}
      <aside
        aria-label="主導航欄"
        className="hidden md:flex md:flex-col md:w-56 md:fixed md:inset-y-0 md:left-0 bg-white border-r border-stone-200 z-30"
      >
        <a
          href="/"
          onClick={(e) => handleLinkClick(e, "/")}
          className="block bg-[#253b33] text-white px-5 py-5 border-b border-[#1b2c26]"
        >
          <div className="text-lg font-semibold tracking-wider">農圃飯店</div>
          <div className="text-[11px] tracking-[0.14em] text-stone-300 mt-0.5">
            FARM HOUSE RESTAURANT
          </div>
          <div className="text-xs text-[#d6be96] mt-2">智能庫存管理系統</div>
        </a>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="功能選單">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentRoute === item.route;
            return (
              <a
                key={item.route}
                href={item.route}
                onClick={(e) => handleLinkClick(e, item.route)}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-sm transition-colors whitespace-nowrap ${
                  isActive
                    ? "bg-[#253b33] text-white"
                    : "text-stone-700 hover:bg-stone-100 hover:text-stone-900"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-stone-200 space-y-2.5">
          <div className="text-xs text-stone-500">示範數據（假設值）</div>
          <button
            type="button"
            onClick={() => {
              setPasscodeDraft(demoPasscode);
              setSettingsOpen(true);
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-sm transition-colors whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>會議設定 / 重設</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Header (< 768px) — compact 48px to stay within 15% sticky cap */}
      <header className="md:hidden sticky top-0 z-30 h-12 bg-[#253b33] text-white px-4 flex items-center justify-between gap-2 border-b border-[#1b2c26]">
        <div className="min-w-0 flex items-baseline gap-2">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, "/")}
            className="text-sm font-semibold tracking-wide whitespace-nowrap shrink-0"
          >
            農圃飯店
          </a>
          <span className="text-[10px] tracking-wider text-stone-300 truncate">
            FARM HOUSE
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-[#d6be96] whitespace-nowrap">{activeNav.label}</span>
          <button
            type="button"
            aria-label="會議設定與重設"
            onClick={() => {
              setPasscodeDraft(demoPasscode);
              setSettingsOpen(true);
            }}
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center text-stone-200 hover:text-white"
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 md:ml-56 min-w-0 flex flex-col">
        {fallbackNotice && (
          <div
            role="status"
            className="bg-amber-50 border-b border-amber-200 px-4 md:px-8 py-2 text-xs text-amber-800 flex items-center justify-between gap-3"
          >
            <span>{fallbackNotice}</span>
            <button
              type="button"
              onClick={() => setFallbackNotice(null)}
              aria-label="關閉提示"
              className="text-amber-700 hover:text-amber-900 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-8 py-5 md:py-8 pb-24 md:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Nav (6 Tabs) */}
      <nav
        aria-label="手機底部導航"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-stone-200 pb-safe"
      >
        <div className="grid grid-cols-6 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentRoute === item.route;
            return (
              <a
                key={item.route}
                href={item.route}
                onClick={(e) => handleLinkClick(e, item.route)}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive ? "text-[#253b33]" : "text-stone-500 hover:text-stone-800"
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-2 right-2 h-0.5 bg-[#253b33]"
                  />
                )}
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="leading-none whitespace-nowrap">{item.shortLabel}</span>
              </a>
            );
          })}
        </div>
      </nav>

      {/* Toast Notification (#253b33 bg, white text) */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 md:right-8 z-50 bg-[#253b33] text-white text-sm px-4 py-3 rounded-sm border border-[#1b2c26] flex items-center gap-3 max-w-sm"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={clearToast}
            aria-label="關閉通知"
            className="text-stone-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Meeting Settings & Reset Modal */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-stone-200 rounded-sm w-full max-w-md p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h2 id="settings-modal-title" className="text-base font-semibold text-[#ab8c5c]">
                會議設定與示範數據
              </h2>
              <button
                type="button"
                aria-label="關閉視窗"
                onClick={() => setSettingsOpen(false)}
                className="text-stone-500 hover:text-stone-900 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-sm text-stone-600 leading-relaxed">
                開會示範前可一鍵還原所有乾貨庫存、浸發批次及盤點紀錄至初始示範數據（假設值）。
              </p>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleReset()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-900 border border-stone-300 rounded-sm transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{isResetting ? "重設中…" : "重設全部示範數據"}</span>
              </button>
            </div>

            <form onSubmit={handleSavePasscode} className="space-y-3 pt-3 border-t border-stone-200">
              <div>
                <label
                  htmlFor="demo-passcode-settings"
                  className="block text-xs font-medium text-stone-600 mb-1"
                >
                  會議 Demo 密碼（如伺服器有設定才需填寫）
                </label>
                <input
                  id="demo-passcode-settings"
                  type="password"
                  value={passcodeDraft}
                  onChange={(e) => setPasscodeDraft(e.target.value)}
                  placeholder="輸入 Demo 密碼"
                  className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="px-4 py-2 text-sm text-stone-600 hover:text-stone-900 border border-stone-200 rounded-sm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm"
                >
                  儲存設定
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 401 Passcode Prompt Modal */}
      {passcodeModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="passcode-modal-title"
          className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSavePasscode}
            className="bg-white border border-stone-200 rounded-sm w-full max-w-sm p-6 space-y-4"
          >
            <h2 id="passcode-modal-title" className="text-base font-semibold text-[#ab8c5c]">
              需要輸入 Demo 密碼
            </h2>
            <p className="text-sm text-stone-600">
              此功能受會議 Demo 密碼保護，請輸入密碼後再試。
            </p>
            <div>
              <label htmlFor="demo-passcode-prompt" className="sr-only">
                Demo 密碼
              </label>
              <input
                id="demo-passcode-prompt"
                type="password"
                value={passcodeDraft}
                onChange={(e) => setPasscodeDraft(e.target.value)}
                placeholder="輸入 Demo 密碼"
                autoFocus
                className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasscodeModalOpen(false)}
                className="px-4 py-2 text-sm text-stone-600 border border-stone-200 rounded-sm"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm"
              >
                確認
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
