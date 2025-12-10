import { useEffect, useMemo, useState } from "react";
import Player from "./app/Player";

export default function App() {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<
    Record<number, { x: number; y: number }>
  >({});
  const [origin, setOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isSettingOrigin, setIsSettingOrigin] = useState(false);

  const adjustedAnnotations = useMemo(() => {
    const adjusted: Record<number, { x: number; y: number }> = {};
    for (const [frame, pos] of Object.entries(annotations)) {
      adjusted[Number(frame)] = {
        x: pos.x - origin.x,
        y: pos.y - origin.y,
      };
    }
    return adjusted;
  }, [annotations, origin]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  }

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  return (
    <div
      className="min-h-screen bg-base-100 flex flex-col items-center justify-center overflow-x-hidden px-4"
    >
      {!videoUrl ? (
        <input
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="file-input"
        />
      ) : (
        <>


          <Player
            videoUrl={videoUrl}
            annotations={annotations}
            origin={origin}
            isSettingOrigin={isSettingOrigin}
            onOriginChange={(newOrigin) => {
              setOrigin(newOrigin);
              setIsSettingOrigin(false);
            }}
            onAnnotate={(frame, position) =>
              setAnnotations((prev) => ({ ...prev, [frame]: position }))
            }
            onToggleOriginSet={() => setIsSettingOrigin(!isSettingOrigin)}
          />

          {/* Instructions */}
          <div className="text-zinc-500 text-sm font-mono space-x-4">
            <span>SPACE = play/pause</span>
            <span>← → = frame by frame</span>
            <span>J/K = ±10 frames</span>
          </div>
        </>
      )}
    </div>
  );
}
