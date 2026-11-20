import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function PageHeader({ title, subtitle, action }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-stone-200">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[#ab8c5c] text-balance">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-stone-500 leading-relaxed text-pretty">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
