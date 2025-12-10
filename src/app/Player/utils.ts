
export const FALLBACK_FPS = 30;
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 10;

export const clampFps = (fps: number | null | undefined) => {
  if (!fps || !isFinite(fps) || fps <= 0) return FALLBACK_FPS;
  return Math.min(FALLBACK_FPS, fps);
};

export const formatTime = (seconds: number) => {
  if (!isFinite(seconds)) return "0:00.00";
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(2);
  return `${mins}:${secs.padStart(5, "0")}`;
};

export const clampScale = (value: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

export const timeToFrame = (time: number, fps: number) => Math.round(time * clampFps(fps));
