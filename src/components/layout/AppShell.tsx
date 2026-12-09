import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Camera,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  RotateCcw,
  Scale,
  TableProperties,
  User,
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
  { route: "/inventory", label: "庫存總表", shortLabel: "總表", icon: TableProperties },
  { route: "/intake", label: "影相入貨", shortLabel: "入貨", icon: Camera },
  { route: "/count", label: "實物盤點", shortLabel: "盤點", icon: Scale },
  { route: "/assistant", label: "AI助手", shortLabel: "AI", icon: MessageSquare },
];

const SUBPAGE_LABELS: Partial<Record<AppRoute, string>> = {
  "/manual-intake": "手動入貨",
  "/soak": "浸發管理",
};

function isNavRouteActive(itemRoute: AppRoute, currentRoute: AppRoute): boolean {
  if (currentRoute === itemRoute) return true;
  if (itemRoute === "/intake" && currentRoute === "/manual-intake") return true;
  if (itemRoute === "/count" && currentRoute === "/soak") return true;
  return false;
}

interface AppShellProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: ReactNode;
}

export function AppShell({ currentRoute, onNavigate, children }: AppShellProps) {
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const authStatus = useInventoryStore((s) => s.authStatus);
  const currentUser = useInventoryStore((s) => s.currentUser);
  const storage = useInventoryStore((s) => s.storage);
  const toastMessage = useInventoryStore((s) => s.toastMessage);
  const clearToast = useInventoryStore((s) => s.clearToast);
  const fallbackNotice = useInventoryStore((s) => s.fallbackNotice);
  const setFallbackNotice = useInventoryStore((s) => s.setFallbackNotice);
  const syncFromServer = useInventoryStore((s) => s.syncFromServer);
  const resetDemoData = useInventoryStore((s) => s.resetDemoData);
  const logout = useInventoryStore((s) => s.logout);

  const isManager = currentUser?.role === "manager";
  const isPostgres = storage === "postgres";

  useEffect(() => {
    setFallbackNotice(null);
    setAccountSheetOpen(false);
    setConfirmResetOpen(false);
  }, [currentRoute, setFallbackNotice]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;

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
  }, [authStatus, syncFromServer]);

  const activePageLabel =
    SUBPAGE_LABELS[currentRoute] ??
    NAV_ITEMS.find((item) => isNavRouteActive(item.route, currentRoute))?.label ??
    NAV_ITEMS[0].label;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, route: AppRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigate(route);
  };

  const handleReset = async () => {
    if (isResetting || !isManager) return;
    setIsResetting(true);
    try {
      const ok = await resetDemoData(isPostgres);
      if (ok) {
        setConfirmResetOpen(false);
        setAccountSheetOpen(false);
      }
    } finally {
      setIsResetting(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const resetWarningText = isPostgres
    ? "注意：此操作將清空 Supabase 資料庫內所有入貨、浸發及盤點紀錄，並還原 59 項零基準清單，無法復原！"
    : "確定清除現有紀錄並還原 59 項初始零基準清單？";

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
            const isActive = isNavRouteActive(item.route, currentRoute);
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

        {/* Signed-in Account Footer */}
        <div className="px-4 py-4 border-t border-stone-200 space-y-3">
          {currentUser && (
            <div className="min-w-0 text-xs text-stone-500 truncate">
              <span>已登入</span>
              <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
              <span className="font-medium text-stone-800">{currentUser.username}</span>
            </div>
          )}

          {isManager && (
            <div className="space-y-1.5">
              {confirmResetOpen ? (
                <div
                  className={`border rounded-sm p-2.5 space-y-2 ${
                    isPostgres
                      ? "bg-red-50 border-red-200"
                      : "bg-stone-50 border-stone-200"
                  }`}
                >
                  <p
                    className={`text-[11px] leading-relaxed ${
                      isPostgres ? "text-red-800 font-medium" : "text-stone-600"
                    }`}
                  >
                    {resetWarningText}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => setConfirmResetOpen(false)}
                      className="px-2 py-1.5 text-xs text-stone-600 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => void handleReset()}
                      className="px-2 py-1.5 text-xs font-medium bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white rounded-sm"
                    >
                      {isResetting ? "重設中…" : "確認重設"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-stone-700 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-sm transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>重設初始清單</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={isLoggingOut}
            onClick={() => void handleLogout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{isLoggingOut ? "登出中…" : "登出"}</span>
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
          <span className="text-xs text-[#d6be96] whitespace-nowrap">{activePageLabel}</span>
          <button
            type="button"
            aria-label="帳戶與登出"
            aria-expanded={accountSheetOpen}
            onClick={() => {
              setConfirmResetOpen(false);
              setAccountSheetOpen((prev) => !prev);
            }}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-stone-200 hover:text-white"
          >
            <User className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Mobile Lightweight Account Sheet */}
      {accountSheetOpen && (
        <div className="md:hidden fixed inset-0 z-40">
          <button
            type="button"
            aria-label="關閉帳戶選單"
            onClick={() => {
              setAccountSheetOpen(false);
              setConfirmResetOpen(false);
            }}
            className="fixed inset-0 bg-stone-900/40"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="帳戶選單"
            className="fixed top-12 right-3 left-3 max-w-xs ml-auto bg-white border border-stone-200 rounded-sm p-4 space-y-3 z-50"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-200">
              <div className="min-w-0 text-xs text-stone-500 truncate">
                <span>已登入</span>
                <span className="mx-1.5 text-stone-300" aria-hidden="true">·</span>
                <span className="text-sm font-semibold text-stone-900">
                  {currentUser?.username ?? "系統帳戶"}
                </span>
              </div>
              <button
                type="button"
                aria-label="關閉帳戶選單"
                onClick={() => {
                  setAccountSheetOpen(false);
                  setConfirmResetOpen(false);
                }}
                className="min-h-[36px] min-w-[36px] -mt-1 -mr-1 flex items-center justify-center text-stone-500 hover:text-stone-900"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {isManager && (
              <div>
                {confirmResetOpen ? (
                  <div
                    className={`border rounded-sm p-3 space-y-2.5 ${
                      isPostgres
                        ? "bg-red-50 border-red-200"
                        : "bg-stone-50 border-stone-200"
                    }`}
                  >
                    <p
                      className={`text-xs leading-relaxed ${
                        isPostgres ? "text-red-800 font-medium" : "text-stone-600"
                      }`}
                    >
                      {resetWarningText}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isResetting}
                        onClick={() => setConfirmResetOpen(false)}
                        className="min-h-[40px] px-3 text-xs text-stone-700 bg-white border border-stone-300 rounded-sm"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={isResetting}
                        onClick={() => void handleReset()}
                        className="min-h-[40px] px-3 text-xs font-medium bg-red-800 hover:bg-red-900 disabled:opacity-50 text-white rounded-sm"
                      >
                        {isResetting ? "重設中…" : "確認重設"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(true)}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 text-sm font-medium text-stone-700 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-sm"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>重設初始清單</span>
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 text-sm font-medium text-stone-800 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm disabled:opacity-50"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isLoggingOut ? "登出中…" : "登出系統"}</span>
            </button>
          </div>
        </div>
      )}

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

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-8 py-5 md:py-8 pb-24 md:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Nav (5 Direct Tabs: 總覽, 總表, 入貨, 盤點, AI) */}
      <nav
        aria-label="手機底部導航"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-stone-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = isNavRouteActive(item.route, currentRoute);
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
    </div>
  );
}
