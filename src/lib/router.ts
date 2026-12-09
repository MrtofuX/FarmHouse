import { useCallback, useEffect, useState } from "react";

export type AppRoute =
  | "/"
  | "/inventory"
  | "/intake"
  | "/manual-intake"
  | "/soak"
  | "/count"
  | "/assistant";

const VALID_ROUTES: ReadonlySet<string> = new Set<AppRoute>([
  "/",
  "/inventory",
  "/intake",
  "/manual-intake",
  "/soak",
  "/count",
  "/assistant",
]);

export function normalizeRoute(pathname: string): AppRoute {
  const cleaned = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return VALID_ROUTES.has(cleaned) ? (cleaned as AppRoute) : "/";
}

export function navigateTo(route: AppRoute): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== route) {
    window.history.pushState({}, "", route);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
}

export function useAppRoute(): [AppRoute, (route: AppRoute) => void] {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== "undefined" ? normalizeRoute(window.location.pathname) : "/"
  );

  useEffect(() => {
    const handlePopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const go = useCallback((next: AppRoute) => {
    navigateTo(next);
    setRoute(next);
  }, []);

  return [route, go];
}
