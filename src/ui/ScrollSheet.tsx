import type { ReactNode } from "react";

// Reusable lacquer sheet for shop, land, bank, fork, and profile choices
export function ScrollSheet({
  title,
  open,
  onClose,
  children,
  wide = false,
  scrim = true,
}: {
  title: string;
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
  scrim?: boolean;
}) {
  if (!open) return null;
  return (
    <div className={"sheet-layer" + (scrim ? "" : " pass-through")} role="dialog" aria-modal={scrim} aria-label={title}>
      {scrim ? onClose ? <button type="button" className="sheet-scrim" aria-label="关闭" onClick={onClose} /> : <div className="sheet-scrim" /> : null}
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
  className = "",
}: {
  kind?: "lacquer" | "parchment" | "ink";
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button type="button" className={"sheet-btn " + kind + (className ? " " + className : "")} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
