import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { preloadAssets } from "./renderer/assetLoader.ts";
import { App } from "./ui/App.tsx";
import "./styles.css";

// Warm the WebP kit, then mount the client
void preloadAssets();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
