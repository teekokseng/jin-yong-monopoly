// Normalize a typed cheat into a canonical code
export function normalizeCheat(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (code === "GO2DOCTOR2" || code === "SHENXING") return "GO2DOCTOR2";
  if (code === "GO2MOREMONEY" || code === "富可敌国") return "GO2MOREMONEY";
  if (code === "GO2ALLTOOLS" || code === "神功大成") return "GO2ALLTOOLS";
  if (code === "GO2DONGFANG" || code === "KUIHUA" || code === "葵花宝典") return "GO2DONGFANG";
  if (code === "DEBUGWIN") return "DEBUGWIN";
  if (/^DICE:\d+$/.test(code) || /^CASH:\d+$/.test(code) || /^ROUND:\d+$/.test(code)) return code;
  return null;
}

// Read the number from a DICE:n, CASH:n, or ROUND:n test cheat
export function cheatAmount(code: string): number | null {
  const match = /^(?:DICE|CASH|ROUND):(\d+)$/.exec(code);
  if (!match) return null;
  return Number(match[1]);
}
