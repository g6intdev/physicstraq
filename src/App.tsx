import { useEffect, useState } from "react";
import Player from "./components/Player";

export default function App() {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<
    Record<number, { x: number; y: number }>
  >({});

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
            onAnnotate={(frame, position) =>
              setAnnotations((prev) => ({ ...prev, [frame]: position }))
            }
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
