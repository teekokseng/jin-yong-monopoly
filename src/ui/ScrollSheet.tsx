import type { ReactNode } from "react";

// Reusable lacquer sheet for shop, land, bank, fork, and profile choices
export function ScrollSheet({
  title,
  open,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="sheet-layer" role="dialog" aria-modal="true" aria-label={title}>
      {onClose ? <button type="button" className="sheet-scrim" aria-label="关闭" onClick={onClose} /> : <div className="sheet-scrim" />}
      <div className={"scroll-sheet" + (wide ? " wide" : "")}>
        <div className="sheet-ribbon">{title}</div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

// Primary lacquer, parchment, or ink action
export function SheetButton({
  kind = "parchment",
  children,
  onClick,
  disabled = false,
}: {
  kind?: "lacquer" | "parchment" | "ink";
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className={"sheet-btn " + kind} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
