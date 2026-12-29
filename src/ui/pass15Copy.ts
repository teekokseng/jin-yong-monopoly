import type { HeroId } from "../engine/types.ts";

// One-line skill effects shown under each hero skill name
export const HERO_SKILL_BLURB: Record<HeroId, { perk: string; quirk: string }> = {
  guojing: { perk: "买地/升级 -20% · 每4回合得弹指神通", quirk: "不攻击黄蓉 · 掷出1点扣100两" },
  huangrong: { perk: "过路费 +25% · 百宝阁 -25%", quirk: "每5回合买叫花鸡 · 陷阱罚款 +20%" },
  yangguo: { perk: "撞到对手顺走250两 · 小游戏 +20%", quirk: "每4回合骰子最多3点" },
  linghuchong: { perk: "开局三件秘籍 · 过路费 -25%", quirk: "每走一格扣20两酒钱" },
  weixiaobao: { perk: "开局双倍银两 · 小游戏 +30%", quirk: "遇袭或恶人谷罚款 ×1.5" },
  zhangwuji: { perk: "免疫恶人谷与陷阱 · 月息一成半", quirk: "同格赠送对手120两" },
  dongfang: { perk: "骰子可到8点 · 道具栏6格 · 高阶租 +35%", quirk: "每6回合跳过行动" },
};

// Full and short runner-up quips. Short lines are the punchline, never a cut.
export const HERO_QUIPS: Record<HeroId, { sad: string; angry: string; sadShort: string; angryShort: string }> = {
  guojing: { sad: "蓉儿，我又输了。", angry: "我还要再练练！", sadShort: "蓉儿我输了", angryShort: "再练十年！" },
  huangrong: { sad: "靖哥哥，我输了…", angry: "哼，下回再赢你！", sadShort: "呜…输了", angryShort: "下次再来!" },
  yangguo: { sad: "姑姑，过儿输了。", angry: "臭骰子！再来比！", sadShort: "姑姑…", angryShort: "臭骰子！" },
  linghuchong: { sad: "酒钱全输光啦！", angry: "谁把我的酒换了？", sadShort: "酒钱没了", angryShort: "谁换我酒？" },
  zhangwuji: { sad: "我还是输了……", angry: "别逼我用九阳功！", sadShort: "又输了…", angryShort: "九阳伺候！" },
  weixiaobao: { sad: "我的银子去哪了？", angry: "哪个家伙出老千？", sadShort: "银子呢？", angryShort: "有人出千！" },
  dongfang: { sad: "绣花都绣歪了。", angry: "本座岂能认输！", sadShort: "绣歪了…", angryShort: "本座不服！" },
};

// Read the skill summary for one hero
export function skillBlurb(heroId: HeroId): { perk: string; quirk: string } {
  return HERO_SKILL_BLURB[heroId];
}

// Read the runner-up quip, using the short line on a short screen
export function heroQuip(heroId: HeroId, mood: "sad" | "angry", short = false): string {
  const quip = HERO_QUIPS[heroId];
  if (short) return mood === "sad" ? quip.sadShort : quip.angryShort;
  return mood === "sad" ? quip.sad : quip.angry;
}
