import { useEffect, useRef, useState } from "react";
import { clampFps, FALLBACK_FPS } from "../utils";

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

export const useFrameDetection = (
  videoUrl: string,
  videoRef: React.RefObject<HTMLVideoElement | null>,
  setCurrentTime: (t: number) => void
) => {
  const [frameRate, setFrameRate] = useState(FALLBACK_FPS);
  const [isDetectingFps, setIsDetectingFps] = useState(false);
  const fpsRef = useRef(frameRate);
  const fpsDetectedRef = useRef(false);
  const autoPlayStartedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const isDetectingFpsRef = useRef(false);
  const isResettingRef = useRef(false);

  useEffect(() => {
    fpsRef.current = frameRate;
  }, [frameRate]);

  // Expose a method to notify interaction so we can kill auto-detect
  const notifyUserInteraction = () => {
    userInteractedRef.current = true;
    if (isDetectingFpsRef.current) {
      isDetectingFpsRef.current = false;
      setIsDetectingFps(false);
      if (videoRef.current) {
        videoRef.current.muted = false;
      }
    }
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let pending = false;
    let detectionTimeout: number | null = null;
    let checkInterval: number | null = null;

    const forcePause = async (v: HTMLVideoElement): Promise<void> => {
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

      if (isDetectingFpsRef.current) {
        if (userInteractedRef.current) return;
        isResettingRef.current = true;
        await forcePause(video);
        if (userInteractedRef.current) {
          isResettingRef.current = false;
          return;
        }
        if (!video.paused) video.pause();

        video.currentTime = 0;
        setCurrentTime(0);
        video.muted = false;
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);

        if (detectionTimeout) clearTimeout(detectionTimeout);
        if (checkInterval) clearInterval(checkInterval);

        setTimeout(() => {
          if (userInteractedRef.current) {
            isResettingRef.current = false;
            return;
          }
          const v = videoRef.current;
          if (v && !v.paused) v.pause();
          isResettingRef.current = false;
        }, 50);
      }
    };

    const startAutoDetection = async () => {
      if (
        fpsDetectedRef.current ||
        autoPlayStartedRef.current ||
        userInteractedRef.current
      )
        return;
      autoPlayStartedRef.current = true;
      isDetectingFpsRef.current = true;
      setIsDetectingFps(true);
      video.muted = true;

      const originalTime = video.currentTime;

      try {
        await video.play();

        detectionTimeout = window.setTimeout(() => {
          if (
            !fpsDetectedRef.current &&
            !userInteractedRef.current &&
            isDetectingFpsRef.current
          ) {
            video.pause();
            video.currentTime = originalTime;
            setCurrentTime(originalTime);
            video.muted = false;
            isDetectingFpsRef.current = false;
            setIsDetectingFps(false);
          }
          if (checkInterval) clearInterval(checkInterval);
        }, 1000);

        checkInterval = window.setInterval(async () => {
          if (fpsDetectedRef.current || userInteractedRef.current) {
            if (checkInterval) clearInterval(checkInterval);
            if (detectionTimeout) clearTimeout(detectionTimeout);

            // Logic inside checkInterval for reset
            if (fpsDetectedRef.current && isDetectingFpsRef.current) {
              if (userInteractedRef.current) return;
              isResettingRef.current = true;
              await forcePause(video);
              if (userInteractedRef.current) {
                isResettingRef.current = false;
                return;
              }
              if (!video.paused) video.pause();

              video.currentTime = 0;
              setCurrentTime(0);
              video.muted = false;
              isDetectingFpsRef.current = false;
              setIsDetectingFps(false);

              setTimeout(() => {
                if (userInteractedRef.current) {
                  isResettingRef.current = false;
                  return;
                }
                const v = videoRef.current;
                if (v && !v.paused) v.pause();
                isResettingRef.current = false;
              }, 50);
            }
          }
        }, 100);
      } catch (err) {
        isDetectingFpsRef.current = false;
        setIsDetectingFps(false);
        video.muted = false;
        autoPlayStartedRef.current = false;
      }
    };

    const handleLoaded = async () => {
      fpsDetectedRef.current = false;
      autoPlayStartedRef.current = false;
      userInteractedRef.current = false;

      await detect();

      if (
        !fpsDetectedRef.current &&
        !userInteractedRef.current &&
        video.duration > 0
      ) {
        startAutoDetection();
      }
    };

    const handlePlay = () => {
      if (isResettingRef.current && !userInteractedRef.current) {
        video.pause();
        return;
      }

      if (!isDetectingFpsRef.current) {
        userInteractedRef.current = true;
      } else {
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
      if (!fpsDetectedRef.current) detect();
    };

    const handleTimeUpdate = () => {
      if (!fpsDetectedRef.current && !isDetectingFpsRef.current) detect();
    };

    video.addEventListener("loadedmetadata", handleLoaded);
    video.addEventListener("play", handlePlay);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("timeupdate", handleTimeUpdate);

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
  }, [videoUrl, setCurrentTime, videoRef]);

  return {
    frameRate,
    isDetectingFps,
    isResettingRef,
    notifyUserInteraction,
  };
};
