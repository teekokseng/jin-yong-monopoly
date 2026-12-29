import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { P12Icon } from "./p12Icon.tsx";
import { placePromptNearHero, type PromptPoint } from "./promptPlace.ts";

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
  anchor = null,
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
  anchor?: PromptPoint | null;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const guess = anchor
    ? placePromptNearHero(anchor, { w: Math.min(392, (typeof window === "undefined" ? 392 : window.innerWidth) - 16), h: 240 }, { left: 0, top: 0, right: typeof window === "undefined" ? 430 : window.innerWidth, bottom: typeof window === "undefined" ? 932 : window.innerHeight })
    : null;
  const [nearStyle, setNearStyle] = useState<CSSProperties | undefined>(guess ? { left: guess.left, top: guess.top, width: guess.right - guess.left, right: "auto", bottom: "auto", height: "auto" } : undefined);
  // Keep the sheet body height available so landscape item text can cap to it
  useLayoutEffect(() => {
    if (!open || !sheetRef.current) return;
    const sheet = sheetRef.current;
    // Publish the current sheet body height for the landscape description cap
    const syncBodyHeight = () => {
      const body = sheet.querySelector(".sheet-body");
      if (body) sheet.style.setProperty("--sheet-body-h", body.clientHeight + "px");
    };
    syncBodyHeight();
    window.addEventListener("resize", syncBodyHeight);
    return () => window.removeEventListener("resize", syncBodyHeight);
  }, [open, title, sheetClass, anchor?.x, anchor?.y, nearStyle]);
  useLayoutEffect(() => {
    if (!open || !anchor || !sheetRef.current) {
      setNearStyle(undefined);
      return;
    }
    const box = sheetRef.current.getBoundingClientRect();
    const placed = placePromptNearHero(
      anchor,
      { w: box.width || Math.min(392, window.innerWidth - 16), h: box.height || 240 },
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    );
    setNearStyle({ left: placed.left, top: placed.top, width: placed.right - placed.left, right: "auto", bottom: "auto", height: "auto", maxHeight: Math.max(160, window.innerHeight - 16) });
  }, [open, anchor?.x, anchor?.y, title, sheetClass]);
  if (!open) return null;
  return (
    <div className={"sheet-layer" + (scrim ? "" : " pass-through")} role="dialog" aria-modal={scrim} aria-label={title}>
      {scrim ? onClose ? <button type="button" className="sheet-scrim" aria-label="关闭" onClick={onClose} /> : <div className="sheet-scrim" /> : null}
      <div
        ref={sheetRef}
        className={"scroll-sheet p12-dialog p12-sheet" + (wide ? " wide" : "") + (sheetClass ? " " + sheetClass : "") + (anchor ? " near-hero" : "")}
        style={nearStyle}
      >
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
