import { useEffect, useMemo, useRef, useState } from "react";
import AnnotationOverlay from "./Player/components/AnnotationOverlay";
import PlayerControls from "./Player/components/PlayerControls";
import { useFrameDetection } from "./Player/hooks/useFrameDetection";
import { useZoomPan } from "./Player/hooks/useZoomPan";
import {
  clampFps,
  timeToFrame,
} from "./Player/utils";

type PlayerProps = {
  videoUrl: string;
  annotations: Record<number, { x: number; y: number }>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
  origin: { x: number; y: number };
  isSettingOrigin: boolean;
  onOriginChange: (newOrigin: { x: number; y: number }) => void;
};

export default function Player({
  videoUrl,
  annotations,
  onAnnotate,
  origin,
  isSettingOrigin,
  onOriginChange,
}: PlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [aspect, setAspect] = useState({ w: 16, h: 9 });
  const [previewOrigin, setPreviewOrigin] = useState<{ x: number; y: number } | null>(null);

  const {
    frameRate,
    isDetectingFps,
    isResettingRef,
    notifyUserInteraction,
  } = useFrameDetection(videoUrl, videoRef, setCurrentTime);

  const {
    mediaScale,
    setMediaScale,
    handleWheel,
    handlePointerDown,
    handlePointerMove: handleZoomPointerMove,
    handlePointerUp,
  } = useZoomPan(scrollRef);

  const frameStep = useMemo(() => 1 / clampFps(frameRate), [frameRate]);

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
    video.addEventListener("play", () => {
      // Don't update playing state if we're resetting
      if (!isResettingRef.current) {
        setIsPlaying(true);
      } else {
        // Force pause if play event fires during reset
        video.pause();
      }
    });
    video.addEventListener("pause", () => setIsPlaying(false));

    return () => {
      video.removeEventListener("timeupdate", updateTime);
      video.removeEventListener("loadedmetadata", updateDuration);
    };
  }, [videoUrl, isResettingRef]);

  // Slider seek — this is the magic juice
  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      notifyUserInteraction();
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
      v.currentTime = Math.max(0, v.currentTime - frameStep); // ~1 frame
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      v.currentTime = Math.min(v.duration, v.currentTime + frameStep);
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

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSettingOrigin) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
        const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
        setPreviewOrigin({ x, y });
      }
    }
    handleZoomPointerMove(e);
  };

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    // Map clicks into the same coordinate space the SVG renders in
    const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
    const y = ((e.clientY - rect.top) / rect.height) * aspect.h;

    if (isSettingOrigin) {
      onOriginChange({ x, y });
      setPreviewOrigin(null);
      return;
    }

    const frame = timeToFrame(video.currentTime, frameRate);

    onAnnotate(frame, { x, y });

    // Step forward one frame and stay paused awaiting next click
    video.pause();
    const nextTime = Math.min(video.duration, video.currentTime + frameStep);
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const currentFrame = timeToFrame(currentTime, frameRate);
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
            style={{
              opacity: isDetectingFps ? 0 : 1,
              pointerEvents: isDetectingFps ? "none" : "auto",
            }}
            onPlay={() => {
              if (isResettingRef.current) {
                videoRef.current?.pause();
              } else {
                setIsPlaying(true);
              }
            }}
            onPause={() => setIsPlaying(false)}
            // Manual clicks on video element also trigger interaction
            onMouseDown={notifyUserInteraction}
            controls={false}
          />
          <AnnotationOverlay
            activeFrames={recentFrames}
            annotations={annotations}
            aspect={aspect}
            axisPosition={isSettingOrigin ? previewOrigin ?? origin : undefined}
          />
        </div>
      </div>

      <PlayerControls
        isPlaying={isPlaying}
        onPlayPause={() =>
          videoRef.current?.paused
            ? videoRef.current?.play()
            : videoRef.current?.pause()
        }
        currentTime={currentTime}
        duration={duration}
        onSeek={handleSeek}
        mediaScale={mediaScale}
        onScaleChange={setMediaScale}
      />
    </div>
  );
}
