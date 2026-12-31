// ============================================================================
//  机台背景广告位 / ADVERTISEMENTS BEHIND THE DICE MACHINES
//  Add an advertiser here and it shows on the boards behind both machines,
//  with a small 广告 label. With an empty list the game shows its own posters.
//  Picture: put a wide image (about 1200 x 675) in public/assets/ads/.
//
//  { name: "某某茶庄", line: "一杯好茶，闯荡江湖", image: "/assets/ads/tea.webp" },
// ============================================================================

export interface Sponsor {
  name: string;
  line: string;
  // Leave out for a plain coloured board with the name on it
  image?: string;
  // How often it comes up next to the others; 1 when left out
  weight?: number;
}

export const SPONSORS: Sponsor[] = [];

// Shown on wide screens while no advertiser has booked the boards
export const HOUSE_POSTERS: Sponsor[] = [
  { name: "金庸大富翁", line: "群侠聚襄阳 一掷定江山" },
  { name: "七七七", line: "三个七 独得彩池" },
  { name: "华山论剑", line: "周六比武 胜者有赏" },
  { name: "福满客栈", line: "过门是客 留下买路钱" },
];
