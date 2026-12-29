import type { ReactNode } from "react";
import { P12Icon } from "./p12Icon.tsx";

// Reusable lacquer sheet for shop, land, bank, fork, and profile choices
export function ScrollSheet({
  title,
  subtitle,
  open,
  onClose,
  children,
  footer,
  wide = false,
  scrim = true,
  sheetClass = "",
}: {
  title: string;
  subtitle?: string;
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  scrim?: boolean;
  sheetClass?: string;
}) {
  if (!open) return null;
  return (
    <div className={"sheet-layer" + (scrim ? "" : " pass-through")} role="dialog" aria-modal={scrim} aria-label={title}>
      {scrim ? onClose ? <button type="button" className="sheet-scrim" aria-label="关闭" onClick={onClose} /> : <div className="sheet-scrim" /> : null}
      <div className={"scroll-sheet p12-dialog p12-sheet" + (wide ? " wide" : "") + (sheetClass ? " " + sheetClass : "")}>
        <div className="p12-header">
          <span className="p12-header-slot" />
          <div className="p12-title p12-nameplate">
            {title}
            {subtitle ? <span className="loc">{subtitle}</span> : null}
          </div>
          {onClose ? (
            <button type="button" className="p12-close" aria-label="关闭" onClick={onClose}>
              <P12Icon name="close" />
            </button>
          ) : (
            <span className="p12-header-slot" />
          )}
        </div>
        <div className="sheet-body">{children}</div>
        {footer ? <div className="p12-footer sheet-actions">{footer}</div> : null}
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
  const tone = kind === "lacquer" ? "vermilion" : kind === "ink" ? "gold" : "jade";
  return (
    <button type="button" className={"sheet-btn p12-btn " + kind + " " + tone + (className ? " " + className : "")} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}
