import { useEffect, useRef, useState } from "react";

type PlayerProps = {
  videoUrl: string;
  annotations: Record<number, { x: number; y: number }>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
};

const FRAME_STEP = 1 / 30;
const MIN_SCALE = 0.1;
const MAX_SCALE = 10;

const timeToFrame = (time: number) => Math.round(time * 30);

export default function Player({
  videoUrl,
  annotations,
  onAnnotate,
}: PlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [aspect, setAspect] = useState({ w: 16, h: 9 });
  const [mediaScale, setMediaScale] = useState(1); // scales both video and overlay together
  const scaleRef = useRef(mediaScale);
  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinchDistance = useRef<number | null>(null);
  const lastPinchCenter = useRef<{ x: number; y: number } | null>(null);

  const clampScale = (value: number) =>
    Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

  useEffect(() => {
    scaleRef.current = mediaScale;
  }, [mediaScale]);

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

    // Map clicks into the same coordinate space the SVG renders in
    const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
    const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
    const frame = timeToFrame(video.currentTime);

    onAnnotate(frame, { x, y });

    // Step forward one frame and stay paused awaiting next click
    video.pause();
    const nextTime = Math.min(video.duration, video.currentTime + FRAME_STEP);
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    // Scroll-to-zoom requires Cmd/Ctrl to avoid hijacking normal scroll.
    // Trackpad pinch events surface with ctrlKey set, so they still work without the user holding a modifier.
    if (!(e.metaKey || e.ctrlKey)) return;
    // Prevent page scroll while zooming.
    e.preventDefault();
    const zoomFactor = Math.exp(-e.deltaY * 0.0015); // smooth trackpad & wheel
    const scrollEl = scrollRef.current;
    if (!scrollEl) {
      setMediaScale((current) => clampScale(current * zoomFactor));
      return;
    }

    const scrollRect = scrollEl.getBoundingClientRect();
    const cursorXInView = e.clientX - scrollRect.left;
    const cursorYInView = e.clientY - scrollRect.top;

    setMediaScale((current) => {
      const next = clampScale(current * zoomFactor);
      // Preserve the point under the cursor by adjusting scroll to the new scale.
      const contentX = (scrollEl.scrollLeft + cursorXInView) / current;
      const contentY = (scrollEl.scrollTop + cursorYInView) / current;
      scrollEl.scrollLeft = contentX * next - cursorXInView;
      scrollEl.scrollTop = contentY * next - cursorYInView;
      return next;
    });
  };

  const updatePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    updatePointer(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    updatePointer(e);

    const pointers = Array.from(activePointers.current.values());
    if (pointers.length < 2) return;

    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const [p1, p2] = pointers;
    const centerX = (p1.x + p2.x) / 2;
    const centerY = (p1.y + p2.y) / 2;
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    const scrollRect = scrollEl.getBoundingClientRect();
    const cursorXInView = centerX - scrollRect.left;
    const cursorYInView = centerY - scrollRect.top;

    // Pan with the centroid movement.
    if (lastPinchCenter.current) {
      const deltaX = centerX - lastPinchCenter.current.x;
      const deltaY = centerY - lastPinchCenter.current.y;
      scrollEl.scrollLeft -= deltaX;
      scrollEl.scrollTop -= deltaY;
    }

    if (lastPinchDistance.current !== null && lastPinchDistance.current > 0) {
      const zoomFactor = distance / lastPinchDistance.current;
      const currentScale = scaleRef.current;
      const nextScale = clampScale(currentScale * zoomFactor);

      // Preserve the point under the pinch center.
      const contentX = (scrollEl.scrollLeft + cursorXInView) / currentScale;
      const contentY = (scrollEl.scrollTop + cursorYInView) / currentScale;
      scrollEl.scrollLeft = contentX * nextScale - cursorXInView;
      scrollEl.scrollTop = contentY * nextScale - cursorYInView;
      setMediaScale(nextScale);
    }

    lastPinchDistance.current = distance;
    lastPinchCenter.current = { x: centerX, y: centerY };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size < 2) {
      lastPinchDistance.current = null;
      lastPinchCenter.current = null;
    }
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
      <div
        ref={scrollRef}
        className="relative w-full max-h-[75vh] bg-neutral overflow-auto rounded-xl shadow-lg"
      >
        <div
          className="relative flex-none mx-auto cursor-crosshair"
          style={{
            width: `${mediaScale * 100}%`,
            aspectRatio: `${aspect.w} / ${aspect.h}`,
            touchAction: "none",
          }}
          onClick={handleOverlayClick}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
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
            viewBox={`0 0 ${aspect.w} ${aspect.h}`}
            preserveAspectRatio="none"
            fill="none"
            stroke="red"
            strokeWidth="1"
            textRendering="optimizeLegibility"
          >
            {recentFrames.map((frame) => {
              const pos = annotations[frame];
              if (!pos) return null;
              const scaleBase = Math.min(aspect.w, aspect.h);
              const size = scaleBase * 0.02;
              const labelSize = scaleBase * 0.032;
              return (
                <g key={frame}>
                  <line
                    x1={pos.x - size}
                    y1={pos.y - size}
                    x2={pos.x + size}
                    y2={pos.y + size}
                    strokeWidth="1"
                    strokeLinecap="round"
                  />
                  <line
                    x1={pos.x + size}
                    y1={pos.y - size}
                    x2={pos.x - size}
                    y2={pos.y + size}
                    strokeWidth="1"
                    strokeLinecap="round"
                  />
                  <text
                    x={pos.x + size * 0.25}
                    y={pos.y - size * 0.25}
                    fontSize={labelSize}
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
            min={MIN_SCALE}
            max={MAX_SCALE}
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
