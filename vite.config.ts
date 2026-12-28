import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite config for the 金庸大富翁 client bundle
export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    sourcemap: false,
    minify: true,
    assetsInlineLimit: 16384,
  },
});
