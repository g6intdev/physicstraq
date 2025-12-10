import { useRef, useState, useEffect } from "react";

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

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
    const updateDuration = () => setDuration(video.duration);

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
    <div className="min-h-screen bg-base-100 flex flex-col items-center justify-center" onKeyDown={handleKeyDown} tabIndex={-1}>
      {!videoUrl ? (
        <input
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="file-input"
        />
      ) : (
        <>
          <div className="relative">
            <video
              ref={videoRef}
              src={videoUrl}
              className="w-full h-full object-cover"
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              controls={false}
            />
            <svg
              className="absolute inset-0 w-full h-full z-10" // Tailwind for top/left/right/bottom:0, full size, high z-index
              viewBox="0 0 100 100" // Example viewBox; adjust to your SVG
              fill="none"
              stroke="white"
              strokeWidth="2"
            >
              {/* Your SVG paths/shapes here, e.g.: */}
              <circle cx="50" cy="50" r="40" />
              <text x="50" y="55" textAnchor="middle" fontSize="20">Overlay</text>
            </svg>
          </div>


          <div className="p-6 w-full">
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
