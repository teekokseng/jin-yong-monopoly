// True when the online-room API answers on this host
export async function onlineRoomReachable(): Promise<boolean> {
  const base = import.meta.env.BASE_URL || "/";
  const url = base.replace(/\/$/, "") + "/api/online-room";
  try {
    const response = await fetch(url, { method: "GET" });
    return response.ok;
  } catch {
    return false;
  }
}
