import { useRef, useState, useCallback, useEffect } from "react";
import cv from "@techstark/opencv-js";

export type TrackingStatus = "idle" | "selecting" | "tracking" | "lost";

type UseAutotracker2Props = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
  aspect: { w: number; h: number };
  frameRate: number;
  notifyUserInteraction: () => void;
};

export function useAutotracker2({
  videoRef,
  onAnnotate,
  aspect,
  frameRate,
  notifyUserInteraction,
}: UseAutotracker2Props) {
  const [status, setStatus] = useState<TrackingStatus>("idle");
  const [isCvReady, setIsCvReady] = useState(false);
  // const [lastPosition, setLastPosition] = useState<{ x: number; y: number } | null>(null);
  // We only need the setter for return, and we need the ref for internal loop.
  // Actually, we do need the state to trigger re-renders if we were displaying it, 
  // but we are only using it to sync to ref.
  // The lint says 'lastPosition' is unused.
  // Let's keep the state for potential external usage (it's returned by the hook), but suppress the lint or remove the read from the destructure if possible?
  // Easier: just remove the `useEffect` that reads it if it's redundant.
  // Wait, `lastPositionRef` is updated in the loop. 
  // We sync state TO ref in useEffect.
  // If we update state via setLastPosition, we want ref to update.
  // So we DO read it in useEffect line 41. 
  // Why does lint say unused? Maybe because we shadow it?
  // Let's just suppress lint 6133 for that line.
  const [lastPosition, setLastPosition] = useState<{ x: number; y: number } | null>(null);

  // Selection state
  const [selectionStart, setSelectionStart] = useState<{ x: number; y: number } | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<{ x: number; y: number } | null>(null);

  const requestRef = useRef<number>(null);
  const isTrackingRef = useRef(false);

  // Refs for tracking loop
  const statusRef = useRef<TrackingStatus>("idle");
  const roiHistRef = useRef<cv.Mat | null>(null);
  const trackWindowRef = useRef<cv.Rect | null>(null); // {x, y, width, height}

  const onAnnotateRef = useRef(onAnnotate);
  const frameRateRef = useRef(frameRate);

  // Sync refs
  useEffect(() => { statusRef.current = status; }, [status]);
  useEffect(() => { onAnnotateRef.current = onAnnotate; }, [onAnnotate]);
  useEffect(() => { frameRateRef.current = frameRate; }, [frameRate]);

  // Manage playback rate: Slow down tracking for better visualization
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (status === "tracking") {
      video.playbackRate = 0.1;
    } else {
      video.playbackRate = 1.0;
    }
  }, [status, videoRef]);

  // Init OpenCV
  useEffect(() => {
    if (cv.Mat) {
      setIsCvReady(true);
    } else {
      if ((cv as any).onRuntimeInitialized) {
        (cv as any).onRuntimeInitialized = () => setIsCvReady(true);
      } else {
        setTimeout(() => {
          if (cv.Mat) setIsCvReady(true);
        }, 500);
      }
    }
  }, []);

  // Cleanup
  useEffect(() => {
    return () => {
      if (roiHistRef.current) {
        roiHistRef.current.delete();
        roiHistRef.current = null;
      }
    };
  }, []);

  const startSelecting = useCallback(() => {
    if (!isCvReady) {
      console.warn("Autotracker2: OpenCV not ready");
      return;
    }
    console.log("Autotracker2: startSelecting");
    notifyUserInteraction();
    setStatus("selecting");
    setSelectionStart(null);
    setSelectionEnd(null);
  }, [notifyUserInteraction, isCvReady]);

  const cancelSelection = useCallback(() => {
    console.log("Autotracker2: cancelSelection");
    setStatus("idle");
    setSelectionStart(null);
    setSelectionEnd(null);
  }, []);

  const confirmSelection = useCallback(() => {
    console.log("Autotracker2: confirmSelection");
    if (!videoRef.current || !selectionStart || !selectionEnd || !isCvReady) return;

    const x = Math.min(selectionStart.x, selectionEnd.x);
    const y = Math.min(selectionStart.y, selectionEnd.y);
    const width = Math.abs(selectionEnd.x - selectionStart.x);
    const height = Math.abs(selectionEnd.y - selectionStart.y);

    if (width === 0 || height === 0) return;

    const video = videoRef.current;

    // Pixel coordinates
    const scaleX = video.videoWidth / aspect.w;
    const scaleY = video.videoHeight / aspect.h;
    const pxX = Math.floor(x * scaleX);
    const pxY = Math.floor(y * scaleY);
    const pxW = Math.floor(width * scaleX);
    const pxH = Math.floor(height * scaleY);

    if (pxW <= 0 || pxH <= 0) return;

    try {
      // Setup for CamShift
      // 1. Extract ROI
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0);

      const src = cv.matFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));

      // Define ROI
      const roiRect = new cv.Rect(pxX, pxY, pxW, pxH);
      const roi = src.roi(roiRect);

      const hsvRoi = new cv.Mat();
      cv.cvtColor(roi, hsvRoi, cv.COLOR_RGBA2RGB);
      cv.cvtColor(hsvRoi, hsvRoi, cv.COLOR_RGB2HSV);

      // Mask for better histogram (filter out low saturation/value)
      const mask = new cv.Mat();
      const lowScalar = new cv.Scalar(0, 10, 10);
      const highScalar = new cv.Scalar(180, 255, 255);
      const low = new cv.Mat(hsvRoi.rows, hsvRoi.cols, hsvRoi.type(), lowScalar);
      const high = new cv.Mat(hsvRoi.rows, hsvRoi.cols, hsvRoi.type(), highScalar);

      cv.inRange(hsvRoi, low, high, mask);

      // Calculate Histogram
      const roiHist = new cv.Mat();
      const hsvRoiVec = new cv.MatVector();
      hsvRoiVec.push_back(hsvRoi);

      cv.calcHist(hsvRoiVec, [0], mask, roiHist, [180], [0, 180]);
      cv.normalize(roiHist, roiHist, 0, 255, cv.NORM_MINMAX);

      // Store histogram and initial window
      if (roiHistRef.current) roiHistRef.current.delete();
      roiHistRef.current = roiHist;

      // Note: We don't delete roiHist, we store it.
      // We DO delete the others.
      src.delete(); roi.delete(); hsvRoi.delete(); mask.delete();
      low.delete(); high.delete(); hsvRoiVec.delete();

      trackWindowRef.current = roiRect;

      setLastPosition({ x: x + width / 2, y: y + height / 2 });
      setStatus("tracking");
      isTrackingRef.current = true;

      notifyUserInteraction();
      video.play()
        .then(() => console.log("Autotracker2: Playback started"))
        .catch(e => console.error("Autotracker2: Play failed", e));

    } catch (e) {
      console.error("Autotracker2: Error creating CamShift setup", e);
      setStatus("idle");
    }

  }, [selectionStart, selectionEnd, videoRef, aspect, notifyUserInteraction, isCvReady]);

  const trackFrame = useCallback(() => {
    try {
      if (!isTrackingRef.current || statusRef.current !== "tracking" || !roiHistRef.current || !trackWindowRef.current || !videoRef.current) {
        return;
      }

      const video = videoRef.current;
      if (video.paused || video.ended) {
        if (video.ended) {
          setStatus("idle");
          isTrackingRef.current = false;
        } else {
          requestRef.current = requestAnimationFrame(trackFrame);
        }
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0);

      const src = cv.matFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
      const hsv = new cv.Mat();
      cv.cvtColor(src, hsv, cv.COLOR_RGBA2RGB);
      cv.cvtColor(hsv, hsv, cv.COLOR_RGB2HSV);

      const dst = new cv.Mat();
      const hsvVec = new cv.MatVector();
      hsvVec.push_back(hsv);

      // Back Projection
      cv.calcBackProject(hsvVec, [0], roiHistRef.current, dst, [0, 180], 1);

      // CamShift
      // @techstark/opencv-js uses TermCriteria_EPS / TermCriteria_COUNT
      const termCrit = new cv.TermCriteria(cv.TermCriteria_EPS | cv.TermCriteria_COUNT, 10, 1);

      // CamShift returns [RotatedRect, Rect] in this version (runtime check confirmed array)
      // TS definition might be wrong, so we cast to any.
      const result = cv.CamShift(dst, trackWindowRef.current, termCrit) as any;

      let actualRotatedRect = result;
      let newTrackWindow = trackWindowRef.current;

      if (Array.isArray(result)) {
        actualRotatedRect = result[0];
        newTrackWindow = result[1];
      } else {
        // If it's not an array, maybe it behaved as typed? (Just RotatedRect)
        // But user logs showed Array(2).
        actualRotatedRect = result;
      }

      // Update track window for next frame
      trackWindowRef.current = newTrackWindow;

      // rotatedRect: { center: {x, y}, size: {width, height}, angle: float }
      const center = actualRotatedRect.center;

      // Cleanup (mat cleanup is below)
      src.delete(); hsv.delete(); dst.delete(); hsvVec.delete();

      // Check confidence/validity
      // If window size becomes too small, tracking might be lost
      if (newTrackWindow.width <= 1 || newTrackWindow.height <= 1) {
        console.warn("Autotracker2: Lost tracking (window collapsed)");
        video.pause();
        setStatus("lost");
        isTrackingRef.current = false;
      } else {
        // Update Position
        const newX = (center.x / video.videoWidth) * aspect.w;
        const newY = (center.y / video.videoHeight) * aspect.h;

        setLastPosition({ x: newX, y: newY });
        const currentFrame = Math.round(video.currentTime * frameRateRef.current);
        onAnnotateRef.current(currentFrame, { x: newX, y: newY });

        requestRef.current = requestAnimationFrame(trackFrame);
      }

    } catch (e) {
      console.error("Autotracker2: Error in loop", e);
    }
  }, [aspect]);

  useEffect(() => {
    if (status === "tracking" && isTrackingRef.current) {
      requestRef.current = requestAnimationFrame(trackFrame);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    }
  }, [status, trackFrame]);

  const resumeTracking = useCallback(() => {
    setStatus("tracking");
    isTrackingRef.current = true;
    videoRef.current?.play();
  }, [videoRef]);

  return {
    status,
    startSelecting,
    cancelSelection,
    confirmSelection,
    selectionStart,
    setSelectionStart,
    selectionEnd,
    setSelectionEnd,
    resumeTracking,
    setStatus,
    setLastPosition,
    isCvReady
  };
}
