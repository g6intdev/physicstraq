import { useEffect, useMemo, useRef, useState } from "react";
import AnnotationOverlay from "./Player/components/AnnotationOverlay";
import PlayerControls from "./Player/components/PlayerControls";
import { useFrameDetection } from "./Player/hooks/useFrameDetection";
import { useZoomPan } from "./Player/hooks/useZoomPan";
import { useAutotracker } from "./Player/hooks/useAutotracker";
// Removed useAutotracker2 import

import {
  clampFps,
  timeToFrame,
} from "./Player/utils";
import Dialog from "./components/Dialog";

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
  const [trackingShape, setTrackingShape] = useState<'rectangle' | 'oval'>('rectangle');

  const [aboutModalOpen, setAboutModalOpen] = useState(false)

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
    notifyUserInteraction,
    onPlay: () => setIsPlaying(true)
  });

  // Removed useAutotracker2 hook call

  // Derived combined status for UI helpers
  const isAnyTracking = trackingStatus === 'tracking';
  const isAnySelecting = trackingStatus === 'selecting';
  const isAnyLost = trackingStatus === 'lost';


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
      if (v.paused) v.play();
      else v.pause();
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
    }
  };

  useEffect(() => {
    // Autofocus container so keyboard shortcuts work immediately
    containerRef.current?.focus();
  }, [videoUrl]);

  const ignoreClickRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);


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



    handleZoomPointerMove(e);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((trackingStatus === 'selecting' || trackingStatus === 'lost') && dragStartRef.current) {
      // Clean up ref
      dragStartRef.current = null;
      // Clean up ref
      dragStartRef.current = null;
      confirmSelection(trackingShape);
      // Clear selection UI so it doesn't linger
      // Clear selection UI so it doesn't linger
      setSelectionStart(null);
      setSelectionEnd(null);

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

    if (trackingStatus === 'selecting') return; // Handled by pointer events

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
      className="w-full h-screen flex flex-col focus:outline-none overflow-hidden"
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <div className="navbar bg-base-100 shadow-sm">
        <button className="btn btn-ghost btn-circle text-base-content/50 hover:text-primary/80" onClick={() => setAboutModalOpen(true)} >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24"
            stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </button>

        <button
          className={`btn btn-sm ${isSettingOrigin ? "btn-error" : "btn-outline btn-primary"}`}
          onClick={onToggleOriginSet}
        >
          {isSettingOrigin ? "Cancel" : "Change Origin"}
        </button>
        {!isAnySelecting && !isAnyTracking && !isAnyLost && (
          <div className="dropdown dropdown-hover">
            <div tabIndex={0} role="button" className="btn btn-sm btn-outline btn-accent">Autotrack ▼</div>
            <ul tabIndex={0} className="dropdown-content z-[1] menu p-2 shadow bg-base-100 rounded-box w-52">
              <li><a onClick={() => { setTrackingShape('rectangle'); startSelecting() }} className={trackingShape === 'rectangle' ? 'active' : ''}>Rectangle</a></li>
              <li><a onClick={() => { setTrackingShape('oval'); startSelecting() }} className={trackingShape === 'oval' ? 'active' : ''}>Oval</a></li>
            </ul>
          </div>
        )}
        {trackingStatus === 'tracking' && (
          <button
            className="btn btn-sm btn-error"
            onClick={() => setTrackingStatus('idle')}
          >
            Stop Tracking
          </button>
        )}

        {(trackingStatus === 'selecting') && (
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              cancelSelection();
            }}
          >
            Cancel
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        className="flex-1 relative w-full overflow-auto"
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
                height: `${(Math.abs(selectionEnd.y - selectionStart.y) / aspect.h) * 100}%`,
                borderRadius: trackingShape === 'oval' ? '50%' : '0'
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
        <div className="fixed bottom-0 w-full backdrop-blur-md bg-base-100/50">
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
      </div>

      {/*about Modal */}
      <Dialog open={aboutModalOpen} onClose={() => setAboutModalOpen(false)}>
        <h1 className="text-3xl font-bold text-center">PhysicsTraq</h1>
        <p className="text-center">Version 1.0 Beta, 11 Dec 2025 Build</p>
        <div className="divider">COPYRIGHT INFO</div>
        <p>Copyright (c) 2025 g6intdev</p>
        <p>This project is licensed under the MIT license, and the source code is freely accessible at the following link.
        </p>
        <a className="link link-primary"
          href="https://github.com/g6intdev/PhysicsTraq">https://github.com/g6intdev/PhysicsTraq</a>
        <div className="divider">ABOUT</div>
        <p>
          PhysicsTraq is a tool for tracking the motion of objects in a video. It uses computer vision to track the objects and then uses physics to calculate the motion of the objects.
          SPACE = play/pause
          <br />
          ← → = frame by frame
          <br />
          J/K = ±10 frames
          <br />
          Autotrack = rectangle or oval
          <br />
          Stop Tracking = stop tracking
          <br />
          Cancel = cancel tracking
          <br />
          Done = done
        </p>

        <div className="modal-action justify-center">
          <a href="https://docs.google.com/forms/d/e/1FAIpQLSea7FPGg8jfparcjMRra1KjXl_op3Qj-nJlGTlV94EV3xGyug/viewform"
            className="btn btn-primary">
            <span>Send feedback</span>
          </a>
          <form method="dialog">
            <button className="btn btn-ghost">
              <span>Done</span>
            </button>
          </form>
        </div>
      </Dialog>
    </div>
  );
}
