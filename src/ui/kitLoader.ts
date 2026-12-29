const KIT_FILES: Array<[string, string]> = [
  ["--kit-scroll", "/assets/ui/kit/scroll-panel.webp"],
  ["--kit-dialog", "/assets/ui/kit/dialog-card.webp"],
  ["--kit-btn-jade", "/assets/ui/kit/btn-jade.webp"],
  ["--kit-btn-vermilion", "/assets/ui/kit/btn-vermilion.webp"],
  ["--kit-btn-gold", "/assets/ui/kit/btn-gold.webp"],
  ["--kit-nameplate", "/assets/ui/kit/nameplate-ink.webp"],
  ["--kit-medal-p1", "/assets/ui/kit/medal-p1-red.webp"],
  ["--kit-medal-p2", "/assets/ui/kit/medal-p2-blue.webp"],
  ["--kit-medal-p3", "/assets/ui/kit/medal-p3-green.webp"],
  ["--kit-medal-p4", "/assets/ui/kit/medal-p4-gold.webp"],
  ["--kit-icon-coin", "/assets/ui/kit/icon-coin.webp"],
  ["--kit-icon-ingot", "/assets/ui/kit/icon-ingot.webp"],
  ["--kit-icon-seal", "/assets/ui/kit/icon-seal.webp"],
  ["--kit-icon-signboard", "/assets/ui/kit/icon-signboard.webp"],
];

let kitPromise: Promise<void> | null = null;

// Decode one kit image and expose it as a CSS url()
function loadKitImage(url: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(url);
    img.onerror = () => resolve("");
    img.src = url;
  });
}

// Load the painted UI kit four files at a time after the board is interactive
export function loadUiKit(): Promise<void> {
  if (kitPromise) return kitPromise;
  kitPromise = (async () => {
    const root = document.documentElement;
    for (let i = 0; i < KIT_FILES.length; i += 4) {
      const batch = KIT_FILES.slice(i, i + 4);
      const loaded = await Promise.all(batch.map(async ([prop, url]) => [prop, await loadKitImage(url)] as const));
      for (const [prop, url] of loaded) {
        if (url) root.style.setProperty(prop, "url(" + url + ")");
      }
    }
    root.classList.add("kit-ready");
  })();
  return kitPromise;
}
