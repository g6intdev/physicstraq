import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type PlayerProps = {
  videoUrl: string;
  annotations: Record<number, { x: number; y: number }>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
};

const MIN_SCALE = 0.1;
const MAX_SCALE = 10;

const FALLBACK_FPS = 30;

const clampFps = (fps: number | null | undefined) => {
  if (!fps || !isFinite(fps) || fps <= 0) return FALLBACK_FPS;
  return Math.min(FALLBACK_FPS, fps);
};

const readDecodedFrames = (video: HTMLVideoElement): number | null => {
  type VideoWithCounters = HTMLVideoElement & {
    webkitDecodedFrameCount?: number;
    mozDecodedFrames?: number;
    getVideoPlaybackQuality?: () => { totalVideoFrames: number };
  };

  const v = video as VideoWithCounters;

  if (typeof v.getVideoPlaybackQuality === "function") {
    return v.getVideoPlaybackQuality().totalVideoFrames;
  }

  if (typeof v.webkitDecodedFrameCount === "number") {
    return v.webkitDecodedFrameCount;
  }

  if (typeof v.mozDecodedFrames === "number") {
    return v.mozDecodedFrames;
  }

  return null;
};

const measureFrameRate = async (
  video: HTMLVideoElement
): Promise<number | null> => {
  const supportsRVFC = "requestVideoFrameCallback" in video;

  if (supportsRVFC) {
    return new Promise((resolve) => {
      let startTime: number | null = null;
      let startFrames: number | null = null;
      let resolved = false;

      const timeoutId = window.setTimeout(() => {
        if (!resolved) {
          resolved = true;
          resolve(null);
        }
      }, 800);

      const handle = (
        _now: number,
        metadata: VideoFrameCallbackMetadata
      ): void => {
        if (resolved) return;

        if (startTime === null) {
          startTime = metadata.mediaTime;
          startFrames = metadata.presentedFrames;
          video.requestVideoFrameCallback(handle);
          return;
        }

        const dt = metadata.mediaTime - startTime;
        const df = metadata.presentedFrames - (startFrames ?? 0);

        if (dt > 0 && df > 0) {
          resolved = true;
          window.clearTimeout(timeoutId);
          resolve(df / dt);
          return;
        }

        video.requestVideoFrameCallback(handle);
      };

      video.requestVideoFrameCallback(handle);
    });
  }

  const decodedFrames = readDecodedFrames(video);
  const currentTime = (video as HTMLVideoElement).currentTime;
  if (decodedFrames && decodedFrames > 0 && currentTime > 0) {
    return decodedFrames / currentTime;
  }

  return null;
};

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
  const [frameRate, setFrameRate] = useState(FALLBACK_FPS);
  const [isDetectingFps, setIsDetectingFps] = useState(false);
  const scaleRef = useRef(mediaScale);
  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinchDistance = useRef<number | null>(null);
  const lastPinchCenter = useRef<{ x: number; y: number } | null>(null);
  const fpsRef = useRef(frameRate);
  const fpsDetectedRef = useRef(false);
  const autoPlayStartedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const isDetectingFpsRef = useRef(false);
  const isResettingRef = useRef(false);

  const clampScale = (value: number) =>
    Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

  useEffect(() => {
    scaleRef.current = mediaScale;
  }, [mediaScale]);

  useEffect(() => {
    fpsRef.current = frameRate;
  }, [frameRate]);

  const frameStep = useMemo(() => 1 / clampFps(frameRate), [frameRate]);

  const timeToFrame = useCallback(
    (time: number) => Math.round(time * clampFps(frameRate)),
    [frameRate]
  );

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
  }, [videoUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let pending = false;
    let detectionTimeout: number | null = null;
    let checkInterval: number | null = null;

    // Force pause video and verify it's paused
    const forcePause = async (v: HTMLVideoElement): Promise<void> => {
      // Multiple pause attempts to ensure it sticks
      v.pause();
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!v.paused) {
        v.pause();
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (!v.paused) {
        v.pause();
      }
    };

    const detect = async () => {
      if (pending || fpsDetectedRef.current) return;
      pending = true;
      const measured = await measureFrameRate(video);
      pending = false;
      if (cancelled || measured === null) return;
      
      fpsDetectedRef.current = true;
      setFrameRate(clampFps(measured));
      
      // If we were auto-detecting, reset video to 0s and restore visibility
      if (isDetectingFpsRef.current) {
        isResettingRef.current = true;
        
        // Force pause BEFORE any other operations
        await forcePause(video);
        
        // Verify paused before proceeding
        if (!video.paused) {
          video.pause();
        }
        
        video.currentTime = 0;
        setCurrentTime(0);
        video.muted = false;
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);
        
        // Cleanup timers
        if (detectionTimeout) clearTimeout(detectionTimeout);
        if (checkInterval) clearInterval(checkInterval);
        
        // Final verification after a brief delay
        setTimeout(() => {
          const v = videoRef.current;
          if (v && !v.paused) {
            v.pause();
          }
          isResettingRef.current = false;
        }, 50);
      }
    };

    const startAutoDetection = async () => {
      if (fpsDetectedRef.current || autoPlayStartedRef.current || userInteractedRef.current) return;
      autoPlayStartedRef.current = true;
      isDetectingFpsRef.current = true;
      setIsDetectingFps(true);
      video.muted = true;
      
      // Store original time
      const originalTime = video.currentTime;
      
      try {
        await video.play();
        
        // Wait up to 1 second for detection
        detectionTimeout = setTimeout(() => {
          if (!fpsDetectedRef.current && !userInteractedRef.current && isDetectingFpsRef.current) {
            video.pause();
            video.currentTime = originalTime;
            setCurrentTime(originalTime);
            video.muted = false;
            isDetectingFpsRef.current = false;
            setIsDetectingFps(false);
          }
          if (checkInterval) clearInterval(checkInterval);
        }, 1000);
        
        // Monitor for detection success
        checkInterval = setInterval(async () => {
          if (fpsDetectedRef.current || userInteractedRef.current) {
            if (checkInterval) clearInterval(checkInterval);
            if (detectionTimeout) clearTimeout(detectionTimeout);
            
            // If detection succeeded, reset video to 0s and restore visibility
            if (fpsDetectedRef.current && isDetectingFpsRef.current) {
              isResettingRef.current = true;
              
              // Force pause BEFORE any other operations
              await forcePause(video);
              
              // Verify paused before proceeding
              if (!video.paused) {
                video.pause();
              }
              
              video.currentTime = 0;
              setCurrentTime(0);
              video.muted = false;
              isDetectingFpsRef.current = false;
              setIsDetectingFps(false);
              
              // Final verification after a brief delay
              setTimeout(() => {
                const v = videoRef.current;
                if (v && !v.paused) {
                  v.pause();
                }
                isResettingRef.current = false;
              }, 50);
            }
          }
        }, 100);
      } catch (err) {
        // Playback failed (e.g., autoplay blocked), fall back to manual detection
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);
        video.muted = false;
        autoPlayStartedRef.current = false;
      }
    };

    const handleLoaded = async () => {
      // Reset detection state for new video
      fpsDetectedRef.current = false;
      autoPlayStartedRef.current = false;
      userInteractedRef.current = false;
      
      // Try initial detection
      await detect();
      
      // If detection failed and video has duration, auto-play to detect FPS
      // Only if user hasn't interacted yet
      if (!fpsDetectedRef.current && !userInteractedRef.current && video.duration > 0) {
        startAutoDetection();
      }
    };

    const handlePlay = () => {
      // Prevent play events during reset
      if (isResettingRef.current) {
        video.pause();
        return;
      }
      
      // If this is a manual play (not auto-detection), mark user interaction
      if (!isDetectingFpsRef.current) {
        userInteractedRef.current = true;
      } else {
        // User manually played during auto-detection, stop it
        userInteractedRef.current = true;
        if (detectionTimeout) clearTimeout(detectionTimeout);
        if (checkInterval) clearInterval(checkInterval);
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);
        video.muted = false;
      }
      
      if (!fpsDetectedRef.current && !isDetectingFpsRef.current) {
        detect();
      }
    };

    const handlePlaying = () => {
      if (!fpsDetectedRef.current) {
        detect();
      }
    };

    const handleTimeUpdate = () => {
      if (!fpsDetectedRef.current && !isDetectingFpsRef.current) {
        detect();
      }
    };

    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("play", handlePlay);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("timeupdate", handleTimeUpdate);

    // Try initial detection
    detect();

    return () => {
      cancelled = true;
      if (detectionTimeout) clearTimeout(detectionTimeout);
      if (checkInterval) clearInterval(checkInterval);
      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("timeupdate", handleTimeUpdate);
    };
  }, [videoUrl]);

  // Slider seek — this is the magic juice
  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      // Mark user interaction to prevent auto-detection interference
      userInteractedRef.current = true;
      // Stop auto-detection if it's running
      if (isDetectingFpsRef.current) {
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);
        videoRef.current.muted = false;
      }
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
    const nextTime = Math.min(video.duration, video.currentTime + frameStep);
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
