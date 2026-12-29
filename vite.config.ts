import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { handleOnlineRoom, isOnlineRoomUrl } from "./server/onlineRoomApi.ts";

const pagesBase = process.env.VITE_BASE || "/";

// Prefix root asset URLs when the Pages build is served from a subpath
function pagesAssetBase(base: string): Plugin {
  const prefix = base.endsWith("/") ? base : base + "/";
  // Rewrite a root /assets/ URL unless the Pages base is already present
  function rewrite(text: string): string {
    if (prefix === "/") return text;
    return text.replace(/(^|["'`(=\s,])\/assets\//g, "$1" + prefix + "assets/");
  }
  // Rewrite copied text files that still point at the domain root
  function rewriteDist(dir: string): void {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        rewriteDist(path);
        continue;
      }
      if (!/\.(html|js|css|json|webmanifest|svg)$/.test(name)) continue;
      const before = readFileSync(path, "utf8");
      let after = rewrite(before);
      if (name === "manifest.webmanifest") after = after.replace(/"start_url":\s*"\/"/, '"start_url": "' + prefix + '"');
      if (after !== before) writeFileSync(path, after);
    }
  }
  let outDir = resolve("dist");
  return {
    name: "pages-asset-base",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    transform(code) {
      const next = rewrite(code);
      return next === code ? null : next;
    },
    writeBundle() {
      if (prefix === "/" || !existsSync(outDir)) return;
      rewriteDist(outDir);
    },
  };
}

// Serve /api/online-room in dev and preview, and write the Grok route into dist
function onlineRoomRoute(): Plugin {
  // Attach the room API ahead of the static file handler
  function attach(server: { middlewares: { use: (fn: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => void) => void } }): void {
    server.middlewares.use((req, res, next) => {
      if (!isOnlineRoomUrl(req.url)) {
        next();
        return;
      }
      void handleOnlineRoom(req, res);
    });
  }
  let outDir = resolve("dist");
  return {
    name: "online-room-route",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer: attach,
    configurePreviewServer: attach,
    writeBundle() {
      if (process.env.VITE_ONLINE !== "1") return;
      const dir = join(outDir, "api");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "online-room"), JSON.stringify({ ok: true }) + "\n");
    },
  };
}

// Vite config for the 金庸大富翁 client bundle
export default defineConfig({
  base: pagesBase,
  plugins: [react(), pagesAssetBase(pagesBase), onlineRoomRoute()],
  build: {
    target: "es2022",
    sourcemap: false,
    minify: true,
    assetsInlineLimit: 16384,
  },
});
