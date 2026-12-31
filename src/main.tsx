import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { preloadAssets } from "./renderer/assetLoader.ts";
import { preloadWuxiaFont } from "./renderer/wuxiaFont.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";
import "./hud.css";
import "./title.css";
import "./machines.css";

// Block double-tap zoom while still allowing button taps
let lastTouch = 0;
document.addEventListener(
  "touchend",
  (event) => {
    const now = Date.now();
    if (now - lastTouch < 280) event.preventDefault();
    lastTouch = now;
  },
  { passive: false },
);
document.addEventListener("gesturestart", (event) => event.preventDefault());

// Warm the WebP kit and WenKai face, then mount the client
void preloadAssets();
preloadWuxiaFont();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
