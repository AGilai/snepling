import type { ReactNode } from "react";

/** Instant label for an icon-only control (the browser's own title tooltip takes about a second). Shows on hover and keyboard focus. */
export function IconTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span role="tooltip" className="pointer-events-none absolute left-0 top-full z-[1200] mt-1 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-bold text-background opacity-0 shadow group-hover:opacity-100 group-focus-within:opacity-100">{label}</span>
    </span>
  );
}
