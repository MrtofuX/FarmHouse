import { useState } from "react";
import { AlertTriangle, Eye, EyeOff, Loader2 } from "lucide-react";
import { useInventoryStore } from "../../lib/store";

export function LoginPage() {
  const needsSetup = useInventoryStore((s) => s.needsSetup);
  const authNotice = useInventoryStore((s) => s.authNotice);
  const login = useInventoryStore((s) => s.login);
  const claimDemoCredentials = useInventoryStore((s) => s.claimDemoCredentials);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setErrorMsg("請輸入用戶名稱及密碼");
      return;
    }

    if (needsSetup) {
      if (trimmedUser.length < 2) {
        setErrorMsg("用戶名稱最少需要 2 個字元");
        return;
      }
      if (password.length < 6) {
        setErrorMsg("首次設定密碼最少需要 6 個字元");
        return;
      }
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = needsSetup
        ? await claimDemoCredentials(trimmedUser, password)
        : await login(trimmedUser, password);

      if (!result.ok) {
        setErrorMsg(result.error ?? "用戶名稱或密碼不正確");
        setPassword("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f6f0] text-stone-900 flex flex-col">
      {/* Top Brand Bar */}
      <header className="bg-[#253b33] text-white border-b border-[#1b2c26]">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-base sm:text-lg font-semibold tracking-[0.12em] whitespace-nowrap shrink-0">
              農圃飯店
            </span>
            <span className="text-[11px] tracking-[0.16em] text-stone-300 truncate">
              FARM HOUSE RESTAURANT
            </span>
          </div>
          <span className="text-xs text-[#d6be96] whitespace-nowrap shrink-0">
            智能庫存管理系統
          </span>
        </div>
      </header>

      {/* Centered Simple Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-[420px] bg-white border border-stone-200 rounded-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5 pb-4 border-b border-stone-200">
            <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
              系統登入
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              請輸入用戶名稱及密碼以進入農圃飯店庫存示範系統。
            </p>
          </div>

          {authNotice && (
            <div
              role="status"
              className="bg-amber-50 border border-amber-200 rounded-sm px-3.5 py-2.5 text-sm text-amber-800"
            >
              {authNotice}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-sm px-3.5 py-2.5 text-sm text-red-800 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-medium text-stone-700 mb-1.5"
              >
                用戶名稱
              </label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="請輸入用戶名稱"
                className="w-full min-h-[46px] px-3.5 py-2.5 text-base bg-white border border-stone-300 focus:border-[#253b33] focus-visible:outline-2 focus-visible:outline-[#253b33] rounded-sm text-stone-900 placeholder:text-stone-400"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-stone-700 mb-1.5"
              >
                密碼
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={needsSetup ? "new-password" : "current-password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="請輸入密碼"
                  className="w-full min-h-[46px] pl-3.5 pr-12 py-2.5 text-base bg-white border border-stone-300 focus:border-[#253b33] focus-visible:outline-2 focus-visible:outline-[#253b33] rounded-sm text-stone-900 placeholder:text-stone-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "隱藏密碼" : "顯示密碼"}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-stone-500 hover:text-stone-800"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-4 py-3 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submitting && (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              )}
              <span>{submitting ? "登入中…" : "登入"}</span>
            </button>
          </form>

          <p className="text-xs text-stone-500 leading-relaxed pt-3 border-t border-stone-100">
            {needsSetup
              ? "此預覽環境尚未設定 DEMO_USERNAME / DEMO_PASSWORD，首次輸入的用戶名稱與密碼（最少 6 位）將設為本次示範登入憑證。"
              : "僅供授權示範檢視使用，登入後可瀏覽全部庫存與操作流程。"}
          </p>
        </div>
      </main>
    </div>
  );
}
