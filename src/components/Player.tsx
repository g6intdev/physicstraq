import { useEffect, useRef, useState } from "react";

type PlayerProps = {
  videoUrl: string;
  annotations: Record<number, { x: number; y: number }>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
};

const FRAME_STEP = 1 / 30;

const timeToFrame = (time: number) => Math.round(time * 30);

export default function Player({
  videoUrl,
  annotations,
  onAnnotate,
}: PlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [aspect, setAspect] = useState({ w: 16, h: 9 });
  const [mediaScale, setMediaScale] = useState(1); // scales both video and overlay together

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateTime = () => setCurrentTime(video.currentTime);
    const updateDuration = () => {
      setDuration(video.duration);
      if (video.videoWidth && video.videoHeight) {
        setAspect({ w: video.videoWidth, h: video.videoHeight });
      }
    };

    video.addEventListener("timeupdate", updateTime);
    video.addEventListener("loadedmetadata", updateDuration);
    video.addEventListener("play", () => setIsPlaying(true));
    video.addEventListener("pause", () => setIsPlaying(false));

    return () => {
      video.removeEventListener("timeupdate", updateTime);
      video.removeEventListener("loadedmetadata", updateDuration);
    };
  }, [videoUrl]);

  // Slider seek — this is the magic juice
  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  };

  // Spacebar = play/pause
  // J = -10 frames, K = +10 frames
  // ← → = single frame
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!videoRef.current) return;

    const v = videoRef.current;

    if (e.key === " ") {
      e.preventDefault();
      v.paused ? v.play() : v.pause();
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      v.currentTime = Math.max(0, v.currentTime - FRAME_STEP); // ~1 frame
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      v.currentTime = Math.min(v.duration, v.currentTime + FRAME_STEP);
    }
    if (e.key === "j") {
      e.preventDefault();
      v.currentTime = Math.max(0, v.currentTime - 0.333);
    }
    if (e.key === "k") {
      e.preventDefault();
      v.currentTime = Math.min(v.duration, v.currentTime + 0.333);
    }
  };

  useEffect(() => {
    // Autofocus container so keyboard shortcuts work immediately
    containerRef.current?.focus();
  }, [videoUrl]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    const frame = timeToFrame(video.currentTime);

    onAnnotate(frame, { x, y });

    // Step forward one frame and stay paused awaiting next click
    video.pause();
    const nextTime = Math.min(video.duration, video.currentTime + FRAME_STEP);
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const currentFrame = timeToFrame(currentTime);
  const recentFrames = Object.keys(annotations)
    .map(Number)
    .filter((frame) => frame <= currentFrame)
    .sort((a, b) => a - b)
    .slice(-10);

  return (
    <div
      ref={containerRef}
      className="w-full max-w-5xl focus:outline-none"
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <div className="relative w-full max-h-[75vh] bg-neutral overflow-auto rounded-xl shadow-lg">
        <div
          className="relative flex-none mx-auto cursor-crosshair"
          style={{
            width: `${mediaScale * 100}%`,
            aspectRatio: `${aspect.w} / ${aspect.h}`,
          }}
          onClick={handleOverlayClick}
        >
          <video
            ref={videoRef}
            src={videoUrl}
            className="w-full h-full object-contain"
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            controls={false}
          />
          <svg
            className="absolute inset-0 w-full h-full z-10 pointer-events-none"
            viewBox="0 0 100 100"
            fill="none"
            stroke="red"
            strokeWidth="1"
            textRendering="optimizeLegibility"
          >
            {recentFrames.map((frame) => {
              const pos = annotations[frame];
              if (!pos) return null;
              const size = 2;
              return (
                <g key={frame}>
                  <line
                    x1={pos.x - size}
                    y1={pos.y - size}
                    x2={pos.x + size}
                    y2={pos.y + size}
                    strokeWidth="0.8"
                    strokeLinecap="round"
                  />
                  <line
                    x1={pos.x + size}
                    y1={pos.y - size}
                    x2={pos.x - size}
                    y2={pos.y + size}
                    strokeWidth="0.8"
                    strokeLinecap="round"
                  />
                  <text
                    x={pos.x + size + 0.5}
                    y={pos.y - size - 0.5}
                    fontSize="3.2"
                    fontFamily='ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace'
                    fontWeight="400"
                    fill="red"
                    stroke="none"
                  >
                    {frame}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="p-6 w-full space-y-4">
        <div className="w-full flex flex-row items-center gap-6 justify-between">
          <button
            onClick={() =>
              videoRef.current?.paused
                ? videoRef.current?.play()
                : videoRef.current?.pause()
            }
            className="text-4xl"
          >
            {isPlaying ? "⏸" : "▶"}
          </button>

          <input
            className="range flex-1"
            type="range"
            min={0}
            max={duration || 0}
            step={0.01}
            value={currentTime}
            onChange={handleSeek}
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
            min={0.1}
            max={10}
            step={0.05}
            value={mediaScale}
            onChange={(e) => setMediaScale(Number(e.target.value))}
          />
          <span className="w-16 text-right font-mono text-sm">
            {(mediaScale * 100).toFixed(0)}%
          </span>
        </div>
      </div>
    </div>
  );
}

function formatTime(seconds: number) {
  if (!isFinite(seconds)) return "0:00.00";
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(2);
  return `${mins}:${secs.padStart(5, "0")}`;
}
