// Pick ogg when the browser can play it, otherwise m4a for Safari
export function audioExtFromCanPlay(canPlayOgg: string): "ogg" | "m4a" {
  return canPlayOgg ? "ogg" : "m4a";
}

// Ask the browser which composed-music container it can decode
export function pickAudioExt(): "ogg" | "m4a" {
  if (typeof document === "undefined") return "m4a";
  const probe = document.createElement("audio");
  return audioExtFromCanPlay(probe.canPlayType("audio/ogg"));
}
