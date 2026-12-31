import { useEffect, useRef, useState, type RefObject } from "react";
import type { GameState } from "../engine/types.ts";
import type { CameraTurn, TownBoard } from "../renderer/townBoard.ts";

const PLAN_PX = 132;

// Round town plan with buttons that walk the camera around the town
export function TownControls({
  board,
  stateRef,
  overview,
  onOverview,
  speed,
  onSpeed,
}: {
  board: TownBoard;
  stateRef: RefObject<GameState>;
  overview: boolean;
  onOverview: (on: boolean) => void;
  speed: 1 | 2 | 3;
  onSpeed: (speed: 1 | 2 | 3) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<CameraTurn>(board.turnMode);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = canvas.height = PLAN_PX * 2;
    const ctx = canvas.getContext("2d")!;
    const timer = window.setInterval(() => {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      board.signAvoid = [...document.querySelectorAll(".town-plan, .town-turns, .day-card, .classic-left, .classic-right, .classic-dock, .score-strip, .world-tools")].map((node) => node.getBoundingClientRect());
      board.drawPlan(ctx, stateRef.current, PLAN_PX);
      setMode((prev) => (prev === board.turnMode ? prev : board.turnMode));
    }, 80);
    return () => window.clearInterval(timer);
  }, [board, stateRef]);

  return (
    <div className="town-controls">
      <button type="button" className={"town-plan" + (overview ? " on" : "")} onClick={() => onOverview(!overview)} aria-label={overview ? "回到侠客" : "全城地图"}>
        <canvas ref={canvasRef} />
      </button>
      <button type="button" className="town-speed" onClick={() => onSpeed(speed === 1 ? 2 : speed === 2 ? 3 : 1)} aria-label={"速度 " + speed + " 倍，点按切换"}>
        {speed}×
      </button>
      <div className="town-turns">
        <button type="button" onClick={() => board.turnBy(-1)} aria-label="向左转镜头">
          ↺
        </button>
        <button type="button" className={"town-auto" + (mode === "auto" ? " on" : "")} onClick={() => board.setTurnMode(mode === "auto" ? "fixed" : "auto")} aria-label={mode === "auto" ? "镜头自动转向，点按固定" : "镜头已固定，点按自动转向"}>
          {mode === "auto" ? "自动" : "固定"}
        </button>
        <button type="button" onClick={() => board.turnBy(1)} aria-label="向右转镜头">
          ↻
        </button>
      </div>
    </div>
  );
}
