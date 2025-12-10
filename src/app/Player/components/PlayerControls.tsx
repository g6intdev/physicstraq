import { formatTime, MAX_SCALE, MIN_SCALE } from "../utils";

type PlayerControlsProps = {
  isPlaying: boolean;
  onPlayPause: () => void;
  currentTime: number;
  duration: number;
  onSeek: (e: React.ChangeEvent<HTMLInputElement>) => void;
  mediaScale: number;
  onScaleChange: (scale: number) => void;
};

export default function PlayerControls({
  isPlaying,
  onPlayPause,
  currentTime,
  duration,
  onSeek,
  mediaScale,
  onScaleChange,
}: PlayerControlsProps) {
  return (
    <div className="p-6 w-full space-y-4">
      <div className="w-full flex flex-row items-center gap-6 justify-between">
        <button onClick={onPlayPause} className="text-4xl">
          {isPlaying ? "⏸" : "▶"}
        </button>

        <input
          className="range flex-1"
          type="range"
          min={0}
          max={duration || 0}
          step={0.01}
          value={currentTime}
          onChange={onSeek}
        />

        <span className="font-mono text-sm w-28 text-right justify-end">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>
      </div>

      <div className="flex items-center gap-4">
        <label className="text-sm font-medium text-zinc-600 w-24">Size</label>
        <input
          className="range flex-1"
          type="range"
          min={MIN_SCALE}
          max={MAX_SCALE}
          step={0.05}
          value={mediaScale}
          onChange={(e) => onScaleChange(Number(e.target.value))}
        />
        <span className="w-16 text-right font-mono text-sm">
          {(mediaScale * 100).toFixed(0)}%
        </span>
      </div>
    </div>
  );
}
