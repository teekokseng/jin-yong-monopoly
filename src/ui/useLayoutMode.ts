import { useEffect, useState } from "react";
import { layoutModeOf, tilesAcross, type LayoutMode } from "./layoutMode.ts";

export interface LayoutInfo {
  mode: LayoutMode;
  width: number;
  height: number;
  tiles: number;
}

// Read the live viewport and classify the HUD layout
function readLayout(): LayoutInfo {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const mode = layoutModeOf(width, height);
  return { mode, width, height, tiles: tilesAcross(mode, width, height) };
}

// Keep layout mode in sync with resize and orientation changes
export function useLayoutMode(): LayoutInfo {
  const [layout, setLayout] = useState<LayoutInfo>(() =>
    typeof window === "undefined" ? { mode: "desktop", width: 1280, height: 720, tiles: 0 } : readLayout(),
  );
  useEffect(() => {
    const sync = () => setLayout(readLayout());
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
    };
  }, []);
  return layout;
}
