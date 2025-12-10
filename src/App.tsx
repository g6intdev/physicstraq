import { useRef, useState, useEffect } from "react";

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [aspect, setAspect] = useState({ w: 16, h: 9 });
  const [mediaScale, setMediaScale] = useState(1); // scales both video and overlay together

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Revoke old URL to prevent memory leaks
    if (videoUrl) URL.revokeObjectURL(videoUrl);

    const url = URL.createObjectURL(file);
    setVideoUrl(url);
  }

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
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!videoRef.current) return;

    const v = videoRef.current;

    if (e.key === " ") {
      e.preventDefault();
      v.paused ? v.play() : v.pause();
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      v.currentTime = Math.max(0, v.currentTime - 1 / 30); // ~1 frame
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      v.currentTime = Math.min(v.duration, v.currentTime + 1 / 30);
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

  return (
    <div
      className="min-h-screen bg-base-100 flex flex-col items-center justify-center overflow-x-hidden px-4"
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      {!videoUrl ? (
        <input
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="file-input"
        />
      ) : (
        <>
          <div className="w-full max-w-5xl">
            <div className="relative w-full max-h-[75vh] bg-neutral overflow-auto rounded-xl shadow-lg">
              <div
                className="relative flex-none mx-auto"
                style={{
                  width: `${mediaScale * 100}%`,
                  aspectRatio: `${aspect.w} / ${aspect.h}`,
                }}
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
                  stroke="white"
                  strokeWidth="2"
                >
                  <circle cx="50" cy="50" r="40" />
                  <text x="50" y="55" textAnchor="middle" fontSize="20">Overlay</text>
                </svg>
              </div>
            </div>
          </div>

          <div className="p-6 w-full max-w-5xl space-y-4">
            <div className="w-full flex flex-row items-center gap-6 justify-between">
              <button
                onClick={() => videoRef.current?.paused ? videoRef.current?.play() : videoRef.current?.pause()}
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
                min={0.5}
                max={10}
                step={0.05}
                value={mediaScale}
                onChange={(e) => setMediaScale(Number(e.target.value))}
              />
              <span className="w-16 text-right font-mono text-sm">{(mediaScale * 100).toFixed(0)}%</span>
            </div>
          </div>
        </>
      )}

      {/* Instructions */}
      {videoUrl && (
        <div className="text-zinc-500 text-sm font-mono space-x-4">
          <span>SPACE = play/pause</span>
          <span>← → = frame by frame</span>
          <span>J/K = ±10 frames</span>
        </div>
      )}
    </div>
  );
}

function formatTime(seconds: number) {
  if (!isFinite(seconds)) return "0:00.00";
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(2);
  return `${mins}:${secs.padStart(5, "0")}`;
} 
