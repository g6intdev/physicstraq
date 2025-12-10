
type AnnotationOverlayProps = {
  activeFrames: number[];
  annotations: Record<number, { x: number; y: number }>;
  aspect: { w: number; h: number };
};

export default function AnnotationOverlay({ activeFrames, annotations, aspect }: AnnotationOverlayProps) {
  return (
    <svg
      className="absolute inset-0 w-full h-full z-10 pointer-events-none"
      viewBox={`0 0 ${aspect.w} ${aspect.h}`}
      preserveAspectRatio="none"
      fill="none"
      stroke="red"
      strokeWidth="1"
      textRendering="optimizeLegibility"
    >
      {activeFrames.map((frame) => {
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
  );
}
