import { useEffect, useMemo, useRef, useState } from "react";
import AnnotationOverlay from "./Player/components/AnnotationOverlay";
import PlayerControls from "./Player/components/PlayerControls";
import { useFrameDetection } from "./Player/hooks/useFrameDetection";
import { useZoomPan } from "./Player/hooks/useZoomPan";
import { useAutotracker } from "./Player/hooks/useAutotracker";
import { useAutotracker2 } from "./Player/hooks/useAutotracker2";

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
  onToggleOriginSet: () => void;
};

export default function Player({
  videoUrl,
  annotations,
  onAnnotate,

  origin,
  isSettingOrigin,
  onOriginChange,
  onToggleOriginSet,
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
    handlePointerDown: handleZoomPointerDown,
    handlePointerMove: handleZoomPointerMove,
    handlePointerUp: handleZoomPointerUp,
  } = useZoomPan(scrollRef);

  const frameStep = useMemo(() => 1 / clampFps(frameRate), [frameRate]);

  // --- Autotracker Integration ---
  const {
    status: trackingStatus,
    startSelecting,
    cancelSelection,
    confirmSelection,
    selectionStart,
    setSelectionStart,
    selectionEnd,
    setSelectionEnd,
    resumeTracking,
    setStatus: setTrackingStatus,
    setLastPosition: setTrackerPosition
  } = useAutotracker({
    videoRef,
    onAnnotate,
    aspect,
    frameRate: clampFps(frameRate),
    notifyUserInteraction
  });

  const {
    status: trackingStatus2,
    startSelecting: startSelecting2,
    cancelSelection: cancelSelection2,
    confirmSelection: confirmSelection2,
    selectionStart: selectionStart2,
    setSelectionStart: setSelectionStart2,
    selectionEnd: selectionEnd2,
    setSelectionEnd: setSelectionEnd2,
    resumeTracking: resumeTracking2,
    setStatus: setTrackingStatus2,
    setLastPosition: setTrackerPosition2,
    isCvReady
  } = useAutotracker2({
    videoRef,
    onAnnotate,
    aspect,
    frameRate: clampFps(frameRate),
    notifyUserInteraction
  });

  // Derived combined status for UI helpers
  const isAnyTracking = trackingStatus === 'tracking' || trackingStatus2 === 'tracking';
  const isAnySelecting = trackingStatus === 'selecting' || trackingStatus2 === 'selecting';
  const isAnyLost = trackingStatus === 'lost' || trackingStatus2 === 'lost';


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
    // If tracking, stop it on manual seek
    if (trackingStatus === 'tracking') {
      setTrackingStatus('idle');
    }
    if (trackingStatus2 === 'tracking') {
      setTrackingStatus2('idle');
    }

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

    // If typing in input, ignore
    if (e.target instanceof HTMLInputElement) return;

    const v = videoRef.current;

    if (e.key === " ") {
      e.preventDefault();
      // If tracking lost, space might mean "resume" if we had a way to just resume
      // For now standard play/pause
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

    // ESC to cancel selection
    if (e.key === "Escape") {
      if (trackingStatus === 'selecting') cancelSelection();
      if (trackingStatus2 === 'selecting') cancelSelection2();
    }
  };

  useEffect(() => {
    // Autofocus container so keyboard shortcuts work immediately
    containerRef.current?.focus();
  }, [videoUrl]);

  const ignoreClickRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragStartRef2 = useRef<{ x: number; y: number } | null>(null);

  // Pointer Handling merged with Zoom/Pan
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    ignoreClickRef.current = false;
    if (trackingStatus === 'selecting' || trackingStatus === 'lost') {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
      const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
      dragStartRef.current = { x, y };
      setSelectionStart({ x, y });
      setSelectionEnd({ x, y });
      e.stopPropagation();
      return;
    }

    // Autotracker 2 selection
    if (trackingStatus2 === 'selecting' || trackingStatus2 === 'lost') {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
      const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
      dragStartRef2.current = { x, y };
      setSelectionStart2({ x, y });
      setSelectionEnd2({ x, y });
      e.stopPropagation();
      return;
    }

    handleZoomPointerDown(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSettingOrigin) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
        const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
        setPreviewOrigin({ x, y });
      }
    }

    if ((trackingStatus === 'selecting' || trackingStatus === 'lost') && dragStartRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
      const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
      // Ensure we keep the start point and just update the end
      setSelectionEnd({ x, y });
      e.stopPropagation();
      return;
    }

    if ((trackingStatus2 === 'selecting' || trackingStatus2 === 'lost') && dragStartRef2.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * aspect.w;
      const y = ((e.clientY - rect.top) / rect.height) * aspect.h;
      setSelectionEnd2({ x, y });
      e.stopPropagation();
      return;
    }

    handleZoomPointerMove(e);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((trackingStatus === 'selecting' || trackingStatus === 'lost') && dragStartRef.current) {
      // Clean up ref
      dragStartRef.current = null;
      confirmSelection();
      // Clear selection UI so it doesn't linger
      setSelectionStart(null);
      setSelectionEnd(null);

      ignoreClickRef.current = true;
      e.stopPropagation();
      return;
    }
    if ((trackingStatus2 === 'selecting' || trackingStatus2 === 'lost') && dragStartRef2.current) {
      dragStartRef2.current = null;
      confirmSelection2();
      setSelectionStart2(null);
      setSelectionEnd2(null);

      ignoreClickRef.current = true;
      e.stopPropagation();
      return;
    }
    handleZoomPointerUp(e);
  }

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (ignoreClickRef.current) {
      ignoreClickRef.current = false;
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    if (trackingStatus === 'selecting' || trackingStatus2 === 'selecting') return; // Handled by pointer events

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

    // If tracking lost, this manual click is the correction
    if (trackingStatus === 'lost') {
      setTrackerPosition({ x, y });
      resumeTracking();
    } else if (trackingStatus2 === 'lost') {
      setTrackerPosition2({ x, y });
      resumeTracking2();
    } else {
      // Normal manual annotation: Step forward one frame and stay paused awaiting next click
      video.pause();
      const nextTime = Math.min(video.duration, video.currentTime + frameStep);
      video.currentTime = nextTime;
      setCurrentTime(nextTime);
    }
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
      <div className="flex gap-2 mb-2">
        <button
          className={`btn btn-sm ${isSettingOrigin ? "btn-error" : "btn-outline btn-primary"}`}
          onClick={onToggleOriginSet}
        >
          {isSettingOrigin ? "Cancel" : "Change Origin"}
        </button>
        {!isAnySelecting && !isAnyTracking && !isAnyLost && (
          <>
            <button
              className="btn btn-sm btn-outline btn-accent"
              onClick={startSelecting}
            >
              Autotrack
            </button>
            <button
              className="btn btn-sm btn-outline btn-secondary"
              onClick={startSelecting2}
              disabled={!isCvReady}
              title={!isCvReady ? "Loading OpenCV..." : "Autotrack with OpenCV"}
            >
              Autotrack 2
            </button>
          </>
        )}
        {trackingStatus === 'tracking' && (
          <button
            className="btn btn-sm btn-error"
            onClick={() => setTrackingStatus('idle')}
          >
            Stop Tracking
          </button>
        )}
        {trackingStatus2 === 'tracking' && (
          <button
            className="btn btn-sm btn-error"
            onClick={() => setTrackingStatus2('idle')}
          >
            Stop Tracking 2
          </button>
        )}
        {(trackingStatus === 'selecting' || trackingStatus2 === 'selecting') && (
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              cancelSelection();
              cancelSelection2();
            }}
          >
            Cancel
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        className="relative w-full max-h-[75vh] bg-neutral overflow-auto"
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
            crossOrigin="anonymous"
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
            axisPosition={isSettingOrigin ? previewOrigin ?? origin : origin}
          />

          {/* ROI Selection Overlay */}
          {(trackingStatus === 'selecting' || trackingStatus === 'lost') && selectionStart && selectionEnd && (
            <div
              className="absolute border-2 border-accent bg-accent/20 pointer-events-none"
              style={{
                left: `${(Math.min(selectionStart.x, selectionEnd.x) / aspect.w) * 100}%`,
                top: `${(Math.min(selectionStart.y, selectionEnd.y) / aspect.h) * 100}%`,
                width: `${(Math.abs(selectionEnd.x - selectionStart.x) / aspect.w) * 100}%`,
                height: `${(Math.abs(selectionEnd.y - selectionStart.y) / aspect.h) * 100}%`
              }}
            />
          )}

          {(trackingStatus2 === 'selecting' || trackingStatus2 === 'lost') && selectionStart2 && selectionEnd2 && (
            <div
              className="absolute border-2 border-secondary bg-secondary/20 pointer-events-none"
              style={{
                left: `${(Math.min(selectionStart2.x, selectionEnd2.x) / aspect.w) * 100}%`,
                top: `${(Math.min(selectionStart2.y, selectionEnd2.y) / aspect.h) * 100}%`,
                width: `${(Math.abs(selectionEnd2.x - selectionStart2.x) / aspect.w) * 100}%`,
                height: `${(Math.abs(selectionEnd2.y - selectionStart2.y) / aspect.h) * 100}%`
              }}
            />
          )}

          {/* Status Overlay */}
          {isAnyLost && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-error text-error-content rounded-lg shadow-lg animate-pulse font-bold">
              Tracking Lost! Click to resume or drag to re-select.
            </div>
          )}

          {isAnySelecting && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-info text-info-content rounded-lg shadow-lg font-bold">
              Click and drag to select the object to track.
            </div>
          )}

        </div>
      </div>

      <div className="flex gap-4 items-end">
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

        <div className="pb-2">
          {/* Controls moved to top */}
        </div>
      </div>
    </div>
  );
}
