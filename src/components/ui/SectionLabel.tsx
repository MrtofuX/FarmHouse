import type { ReactNode } from "react";

interface SectionLabelProps {
  children: ReactNode;
  className?: string;
}

export function SectionLabel({ children, className = "" }: SectionLabelProps) {
  return (
    <h2
      className={`text-xs font-semibold tracking-widest text-[#ab8c5c] ${className}`}
    >
      {children}
    </h2>
  );
}
