export const WUXIA_FONT = '"LXGW WenKai TC", KaiTi, "STKaiti", "Kaiti SC", "楷体", serif';

// Canvas face for plaques, pops, and calligraphic silver deltas
export function wuxiaFont(size: number, weight: 400 | 700 = 700): string {
  return weight + " " + size + "px " + WUXIA_FONT;
}

// Warm the webfont so the first canvas plaque is already WenKai
export function preloadWuxiaFont(): void {
  if (typeof document === "undefined" || !document.fonts) return;
  void document.fonts.load('700 18px "LXGW WenKai TC"');
  void document.fonts.load('400 16px "LXGW WenKai TC"');
}
