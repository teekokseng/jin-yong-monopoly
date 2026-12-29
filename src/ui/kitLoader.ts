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

const PASS12B_FILES: Array<[string, string]> = [
  ["--p12-btn-round", "/assets/ui/pass12b/btn-action-round.webp"],
  ["--p12-btn-round-pressed", "/assets/ui/pass12b/btn-action-round-pressed.webp"],
  ["--p12-tap-zone", "/assets/ui/pass12b/btn-tap-zone.webp"],
  ["--p12-building-plinth", "/assets/ui/pass12b/building-plinth.webp"],
  ["--p12-burst-rays", "/assets/ui/pass12b/burst-rays.webp"],
  ["--p12-chest-glow", "/assets/ui/pass12b/chest-glow.webp"],
  ["--p12-coin-burst", "/assets/ui/pass12b/coin-burst-sprite.webp"],
  ["--p12-dpad", "/assets/ui/pass12b/dpad-base.webp"],
  ["--p12-icon-close", "/assets/ui/pass12b/icon-close.webp"],
  ["--p12-icon-deposit", "/assets/ui/pass12b/icon-deposit.webp"],
  ["--p12-icon-dizzy", "/assets/ui/pass12b/icon-dizzy.webp"],
  ["--p12-icon-fire", "/assets/ui/pass12b/icon-fire.webp"],
  ["--p12-icon-music", "/assets/ui/pass12b/icon-music.webp"],
  ["--p12-icon-scoreboard", "/assets/ui/pass12b/icon-scoreboard.webp"],
  ["--p12-icon-secret", "/assets/ui/pass12b/icon-scroll-secret.webp"],
  ["--p12-icon-settings", "/assets/ui/pass12b/icon-settings.webp"],
  ["--p12-icon-withdraw", "/assets/ui/pass12b/icon-withdraw.webp"],
  ["--p12-reward-scroll", "/assets/ui/pass12b/reward-scroll.webp"],
  ["--p12-seal-mine", "/assets/ui/pass12b/seal-mine.webp"],
  ["--p12-seal-taken", "/assets/ui/pass12b/seal-taken.webp"],
  ["--p12-value-tile", "/assets/ui/pass12b/value-tile.webp"],
  ["--p12-victory-plinth", "/assets/ui/pass12b/victory-plinth.webp"],
  ["--p12-victory-scroll", "/assets/ui/pass12b/victory-scroll.webp"],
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

// Load a file list four images at a time onto CSS variables
async function loadVarBatch(files: Array<[string, string]>): Promise<void> {
  const root = document.documentElement;
  for (let i = 0; i < files.length; i += 4) {
    const batch = files.slice(i, i + 4);
    const loaded = await Promise.all(batch.map(async ([prop, url]) => [prop, await loadKitImage(url)] as const));
    for (const [prop, url] of loaded) {
      if (url) root.style.setProperty(prop, "url(" + url + ")");
    }
  }
}

// Load the painted UI kit, then Pass 12b art, four files at a time after the board is interactive
export function loadUiKit(): Promise<void> {
  if (kitPromise) return kitPromise;
  kitPromise = (async () => {
    await loadVarBatch(KIT_FILES);
    document.documentElement.classList.add("kit-ready");
    await loadVarBatch(PASS12B_FILES);
    document.documentElement.classList.add("p12-art-ready");
  })();
  return kitPromise;
}

// Public URL for one Pass 12b painting
export function pass12bUrl(name: string): string {
  return "/assets/ui/pass12b/" + name + ".webp";
}
