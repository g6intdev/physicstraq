import { useRef, useState, useCallback, useEffect } from "react";
import { extractTemplate, findTemplate, type Template } from "../utils/trackerUtils";

export type TrackingStatus = "idle" | "selecting" | "tracking" | "lost";

type UseAutotrackerProps = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onAnnotate: (frame: number, position: { x: number; y: number }) => void;
  aspect: { w: number; h: number };
  frameRate: number;
  notifyUserInteraction: () => void;
  onPlay?: () => void;
};

export function useAutotracker({
  videoRef,
  onAnnotate,
  aspect,
  frameRate,
  notifyUserInteraction,
  onPlay,
}: UseAutotrackerProps) {
  const [status, setStatus] = useState<TrackingStatus>("idle");
  const [template, setTemplate] = useState<Template | null>(null);
  const [lastPosition, setLastPosition] = useState<{ x: number; y: number } | null>(null);

  // Selection state
  const [selectionStart, setSelectionStart] = useState<{ x: number; y: number } | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<{ x: number; y: number } | null>(null);

  const requestRef = useRef<number>(null);
  const isTrackingRef = useRef(false);

  // Refs for tracking loop to avoid dependency updates cancellation
  const statusRef = useRef<TrackingStatus>("idle");
  const templateRef = useRef<Template | null>(null);
  const lastPositionRef = useRef<{ x: number; y: number } | null>(null);
  const onAnnotateRef = useRef(onAnnotate);
  const frameRateRef = useRef(frameRate);

  // Sync refs with state/props
  useEffect(() => { statusRef.current = status; }, [status]);
  useEffect(() => { templateRef.current = template; }, [template]);
  useEffect(() => { lastPositionRef.current = lastPosition; }, [lastPosition]);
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

  // Confidence threshold
  const CONFIDENCE_THRESHOLD = 0.25;

  const startSelecting = useCallback(() => {
    console.log("Autotracker: startSelecting");
    notifyUserInteraction();
    setStatus("selecting");
    setSelectionStart(null);
    setSelectionEnd(null);
  }, [notifyUserInteraction]);

  const cancelSelection = useCallback(() => {
    console.log("Autotracker: cancelSelection");
    setStatus("idle");
    setSelectionStart(null);
    setSelectionEnd(null);
  }, []);

  const confirmSelection = useCallback((shape: 'rectangle' | 'oval' = 'rectangle') => {
    console.log("Autotracker: confirmSelection", shape);
    if (!videoRef.current || !selectionStart || !selectionEnd) return;

    const x = Math.min(selectionStart.x, selectionEnd.x);
    const y = Math.min(selectionStart.y, selectionEnd.y);
    const width = Math.abs(selectionEnd.x - selectionStart.x);
    const height = Math.abs(selectionEnd.y - selectionStart.y);

    if (width === 0 || height === 0) return;

    const roi = { x, y, width, height };
    const templ = extractTemplate(videoRef.current, roi, aspect, shape);

    if (templ) {
      setTemplate(templ);
      setLastPosition({ x: x + width / 2, y: y + height / 2 });
      setStatus("tracking");
      isTrackingRef.current = true;

      // Annotate the first frame immediately
      // We need to convert video time to frame number
      // Assuming the consumer of this hook handles the current frame derived from time
      // But we can't get frame number here easily without `timeToFrame` util or prop.
      // Ideally, the parent calls onAnnotate, so we just provide the position.
      // For now, let's start the tracking loop.

      console.log("Autotracker: Template set, starting playback");
      notifyUserInteraction(); // Ensure FPS detector knows we are busy
      videoRef.current.play()
        .then(() => {
          console.log("Autotracker: Playback started");
          onPlay?.();
        })
        .catch(e => console.error("Autotracker: Play failed", e));
    } else {
      console.error("Autotracker: Failed to extract template");
      setStatus("idle");
    }
  }, [selectionStart, selectionEnd, videoRef, aspect, notifyUserInteraction, onPlay]);

  // The tracking loop
  const trackFrame = useCallback(function trackFrame() {
    try {
      // Read from refs to avoid dependency changes
      const currentStatus = statusRef.current;
      const currentTemplate = templateRef.current;
      const currentLastPos = lastPositionRef.current;

      // console.log("Autotracker: trackFrame called");
      if (!isTrackingRef.current || currentStatus !== "tracking") {
        return;
      }
      if (!videoRef.current || !currentTemplate || !currentLastPos) {
        return;
      }

      const video = videoRef.current;
      // console.log("Autotracker: Loop tick", { paused: video.paused, currentTime: video.currentTime, ended: video.ended });

      if (video.paused || video.ended) {
        if (video.ended) {
          console.log("Autotracker: Video ended");
          setStatus("idle");
          isTrackingRef.current = false;
        } else {
          // wait for play
          // console.log("Autotracker: Waiting for play...");
          requestRef.current = requestAnimationFrame(trackFrame);
        }
        return;
      }

      // Matching
      const match = findTemplate(video, currentTemplate, currentLastPos, aspect);
      // console.log("Autotracker: Match result", match);

      if (match && match.confidence > CONFIDENCE_THRESHOLD) {
        setLastPosition({ x: match.x, y: match.y });
        // Note: setLastPosition updates state, triggering re-render, 
        // but trackFrame is now stable so useEffect won't cancel RAF.

        const currentFrame = Math.round(video.currentTime * frameRateRef.current);

        onAnnotateRef.current(currentFrame, { x: match.x, y: match.y });

        requestRef.current = requestAnimationFrame(trackFrame);
      } else {
        console.warn("Autotracker: Tracking low confidence:", match?.confidence);
        video.pause();
        setStatus("lost");
        isTrackingRef.current = false;
      }
    } catch (e) {
      console.error("Autotracker: logical error in trackFrame", e);
    }
  }, [aspect, videoRef]); // Dependencies that actually require loop recreation? specific video aspect?
  // Ideally trackFrame should have NO dependencies if we use refs for everything.
  // aspect is stable or ref'd? aspect is state. Let's rely on it being relatively stable or restart if it changes.

  useEffect(() => {
    console.log("Autotracker: useEffect loop starter", status);
    if (status === "tracking" && isTrackingRef.current) {
      console.log("Autotracker: Starting RAF loop (stable)");
      requestRef.current = requestAnimationFrame(trackFrame);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [status, trackFrame]);

  // Restart tracking after manual correction
  const resumeTracking = useCallback((newRoi?: { x: number; y: number; width: number; height: number }) => {
    if (newRoi && videoRef.current) {
      // Update template if a new ROI is provided (re-learning the object)
      const templ = extractTemplate(videoRef.current, newRoi, aspect);
      if (templ) {
        setTemplate(templ);
      }
    }
    // If no new ROI, we assume the user just clicked the point and we keep the old template
    // OR maybe we should always re-grab the template at the new manual point?
    // For simplicity, let's just resume with old template if no ROI, 
    // BUT usually "lost" means appearance changed, so re-grabbing is safer if possible.
    // However, `onAnnotate` just gives a point. 
    // Let's Start simple: User clicks a point -> we assume object is centered there -> update lastPosition -> resume.

    // Correcting:
    // Ideally, the user clicks to correct the position.
    // We should probably grab a new template around that new point using the OLD template dimensions.

    if (videoRef.current && template && lastPosition) {
      // Recenter logic would go here if we wanted to update the template automatically
      // For iteration 1, let's just resume searching.
    }

    setStatus("tracking");
    isTrackingRef.current = true;
    videoRef.current?.play();
  }, [videoRef, aspect, template, lastPosition]);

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
    setStatus, // Expose setter to allow manual override or "Stop Tracking"
    setLastPosition, // Allow external component to update position (manual fix)
    templateDimensions: template ? { w: template.width, h: template.height } : null
  };
}
