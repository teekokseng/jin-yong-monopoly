import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { preloadAssets } from "./renderer/assetLoader.ts";
import { preloadWuxiaFont } from "./renderer/wuxiaFont.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";

// Warm the WebP kit and WenKai face, then mount the client
void preloadAssets();
preloadWuxiaFont();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
