import { useEffect, useRef, useState } from "react";
import { clampScale } from "../utils";

export const useZoomPan = (
  scrollRef: React.RefObject<HTMLDivElement | null>,
) => {
  const [mediaScale, setMediaScale] = useState(1);
  const scaleRef = useRef(mediaScale);
  const activePointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinchDistance = useRef<number | null>(null);
  const lastPinchCenter = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    scaleRef.current = mediaScale;
  }, [mediaScale]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    const zoomFactor = Math.exp(-e.deltaY * 0.0015);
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

  return {
    mediaScale,
    setMediaScale,
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  };
};
