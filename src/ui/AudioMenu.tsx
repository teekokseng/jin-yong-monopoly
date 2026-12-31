import { useEffect, useState } from "react";
import { soundEngine } from "../audio/soundEngine.ts";
import { wuxiaAudio } from "../audio/wuxiaAudioV5.ts";
import { ScrollSheet, SheetButton } from "./ScrollSheet.tsx";
import type { AudioSettings } from "./settings.ts";

// Volume sheet for master, BGM, SFX, mute, and match speed
export function AudioMenu({
  open,
  speed,
  overview,
  onClose,
  onSpeed,
  onOverview,
  onExit,
}: {
  open: boolean;
  speed?: 1 | 2 | 3;
  overview?: boolean;
  onClose: () => void;
  onSpeed?: (speed: 1 | 2 | 3) => void;
  onOverview?: () => void;
  onExit?: () => void;
}) {
  // Leaving throws the match away, so it takes a second press
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!open) setLeaving(false);
  }, [open]);
  const [mix, setMix] = useState<AudioSettings>(() => ({ ...wuxiaAudio.settings }));

  // Write one slider into the persisted audio mix
  function change(partial: Partial<AudioSettings>) {
    soundEngine.unlock();
    const next = soundEngine.setMix(partial);
    setMix({ ...wuxiaAudio.settings, ...next });
  }

  return (
    <ScrollSheet
      title="江湖音律"
      open={open}
      onClose={onClose}
      footer={
        <>
          <SheetButton kind={mix.muted ? "lacquer" : "parchment"} onClick={() => change({ muted: !mix.muted })}>
            {mix.muted ? "开音" : "静音"}
          </SheetButton>
          {onSpeed && speed ? (
            ([1, 2, 3] as const).map((step) => (
              <SheetButton key={step} kind={speed === step ? "lacquer" : "parchment"} onClick={() => onSpeed(step)}>
                {step === 1 ? "常速" : step === 2 ? "加快" : "飞快"}
              </SheetButton>
            ))
          ) : null}
          {onOverview ? (
            <SheetButton kind={overview ? "lacquer" : "parchment"} onClick={onOverview}>
              {overview ? "跟随侠客" : "全景观镇"}
            </SheetButton>
          ) : null}
          {onExit ? (
            <SheetButton kind={leaving ? "lacquer" : "parchment"} onClick={() => (leaving ? onExit() : setLeaving(true))}>
              {leaving ? "再按放弃本局" : "退回江湖帖"}
            </SheetButton>
          ) : null}
        </>
      }
    >
      <label className="mix-row">
        总音量
        <input type="range" min={0} max={100} value={Math.round(mix.master * 100)} onChange={(event) => change({ master: Number(event.target.value) / 100 })} />
      </label>
      <label className="mix-row">
        丝竹
        <input type="range" min={0} max={100} value={Math.round(mix.bgm * 100)} onChange={(event) => change({ bgm: Number(event.target.value) / 100 })} />
      </label>
      <label className="mix-row">
        音效
        <input type="range" min={0} max={100} value={Math.round(mix.sfx * 100)} onChange={(event) => change({ sfx: Number(event.target.value) / 100 })} />
      </label>
    </ScrollSheet>
  );
}
