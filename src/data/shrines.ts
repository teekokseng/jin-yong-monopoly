import type { ShrineDef, ShrineId } from "../engine/types.ts";

// Eight three-choice 奇遇 scrolls
export const SHRINES: ShrineDef[] = [
  {
    id: "saodiseng",
    name: "偶遇扫地僧",
    highStakes: false,
    intro: "藏经阁外，一位老僧扫着落叶，抬眼看你。",
    choices: [
      { id: "a", label: "请教内功", hint: "获得 1,200 两" },
      { id: "b", label: "求授轻功", hint: "获得轻功鞋" },
      { id: "c", label: "帮忙扫地", hint: "失去 400 两，下回多走 2 步" },
    ],
  },
  {
    id: "beggar",
    name: "客栈老乞丐",
    highStakes: false,
    intro: "醉仙楼门口，老乞丐伸手讨一口热汤。",
    choices: [
      { id: "a", label: "施舍三百两", hint: "获得玉蜂浆" },
      { id: "b", label: "请他喝酒", hint: "花费 200 两，获得 700 两赏钱" },
      { id: "c", label: "装作没看见", hint: "被摸走一件道具，没有则失去 500 两" },
    ],
  },
  {
    id: "huashan_cave",
    name: "华山秘洞",
    highStakes: true,
    intro: "华山奇遇坛后裂开一道石缝，金光隐隐。",
    choices: [
      { id: "a", label: "深入探宝", hint: "五成获得 3,000 两，否则失去 1,500 两" },
      { id: "b", label: "谨慎取金", hint: "稳得 800 两" },
      { id: "c", label: "原路返回", hint: "平安无事" },
    ],
  },
  {
    id: "gaibang",
    name: "丐帮募捐",
    highStakes: false,
    intro: "丐帮弟子捧着破碗，请英雄解囊。",
    choices: [
      { id: "a", label: "捐出一千两", hint: "每位对手向你支付 350 两" },
      { id: "b", label: "捐出三百两", hint: "获得龟息功" },
      { id: "c", label: "婉言谢绝", hint: "每位对手从你这里拿走 120 两" },
    ],
  },
  {
    id: "peach_array",
    name: "东邪桃花阵",
    highStakes: false,
    intro: "桃花纷落，阵门忽开忽合。",
    choices: [
      { id: "a", label: "硬闯桃阵", hint: "随机前进或后退，可能失去 800 两" },
      { id: "b", label: "请教阵法", hint: "花费 600 两，获得控步骰" },
      { id: "c", label: "绕道而行", hint: "后退 2 格" },
    ],
  },
  {
    id: "bounty",
    name: "江湖悬赏令",
    highStakes: false,
    intro: "城门口贴着一张墨迹未干的悬赏。",
    choices: [
      { id: "a", label: "接下镖银", hint: "获得 1,800 两，下回合眩晕" },
      { id: "b", label: "举报恶人", hint: "从最富的对手现金中取 700 两" },
      { id: "c", label: "撕掉榜文", hint: "平安无事" },
    ],
  },
  {
    id: "auction",
    name: "绝世秘籍拍卖",
    highStakes: true,
    intro: "华山坛上支起木案，秘籍论本叫价。",
    choices: [
      { id: "a", label: "豪掷两千", hint: "获得两件随机道具" },
      { id: "b", label: "捡漏八百", hint: "获得一件随机道具" },
      { id: "c", label: "只看不买", hint: "平安无事" },
    ],
  },
  {
    id: "zijin",
    name: "紫禁风波",
    highStakes: true,
    intro: "紫禁之巅风声紧，宫门半开半掩。",
    choices: [
      { id: "a", label: "进宫面圣", hint: "获得 2,500 两，失去一件道具" },
      { id: "b", label: "溜之大吉", hint: "失去 500 两" },
      { id: "c", label: "浑水摸鱼", hint: "从最富对手取 1,000 两，三成失手再失 1,500 两" },
    ],
  },
];

// Lookup a shrine by id
export function shrineById(id: ShrineId): ShrineDef {
  const shrine = SHRINES.find((s) => s.id === id);
  if (!shrine) throw new Error("unknown shrine " + id);
  return shrine;
}

export const NORMAL_SHRINES: ShrineId[] = SHRINES.filter((s) => !s.highStakes).map((s) => s.id);
export const HIGH_SHRINES: ShrineId[] = SHRINES.filter((s) => s.highStakes).map((s) => s.id);
