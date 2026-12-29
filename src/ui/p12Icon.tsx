import type { ReactNode } from "react";

// Painted Pass 12b icon that appears after the throttled art load
export function P12Icon({ name, className = "" }: { name: string; className?: string }) {
  return <span className={"p12-icon p12-icon-" + name + (className ? " " + className : "")} aria-hidden="true" />;
}

// Medal portrait frame for one seat
export function P12Medal({
  seatId,
  children,
  size = 56,
  className = "",
}: {
  seatId: number;
  children: ReactNode;
  size?: number;
  className?: string;
}) {
  return (
    <span className={"p12-medal p" + seatId + (className ? " " + className : "")} style={{ ["--size" as string]: size + "px" }}>
      {children}
      <img className="frame" src={"/assets/ui/kit/medal-p" + (seatId + 1) + "-" + ["red", "blue", "green", "gold"][seatId] + ".webp"} alt="" />
    </span>
  );
}
