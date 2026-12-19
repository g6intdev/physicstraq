# PhysicsTraq

PhysicsTraq is an experimental, browser-based video motion-tracking tool for physics experiments and visual motion analysis. It lets you mark an object's position frame by frame or automatically follow it across a video, then inspect its recent trajectory against an adjustable reference origin.

**Status:** Version 1.0 Beta, as identified in the application's About dialog. The project is a prototype, not a calibrated scientific measurement tool.

![PhysicsTraq tracking a moving blue ball, with red position markers, frame labels, dashed reference axes, and playback controls](docs/tracking-demo.png)

*Automatic tracking of a synthetic moving-object video. Red crosses mark recent tracked positions, and purple dashed lines indicate the selected reference origin.*

## Features

- **Local video playback:** Open a video file supported by your browser, play or pause it, and seek using the timeline.
- **Manual tracking:** Click an object to annotate its position and advance approximately one frame.
- **Automatic tracking:** Drag a rectangular or oval region around an object to follow it using template matching. If matching confidence drops, correct the position manually or select a new region to resume.
- **Reference origin:** Reposition the displayed coordinate axes by selecting a point on the video.
- **Video navigation:** Use keyboard shortcuts and a zoom slider, or zoom with Ctrl/Command + mouse wheel or a two-finger pinch.
- **Trajectory overlay:** Display up to ten recent annotated positions with their estimated frame numbers.

Video files are read locally using browser object URLs. The tracking workflow runs in the browser; there is no video-upload backend in this repository.

## Getting started

### Requirements

- Node.js 22.12 or later (Node.js 24 LTS recommended)
- npm
- A modern browser with HTML video and Canvas support

### Run locally

```sh
git clone https://github.com/g6intdev/physicstraq.git
cd physicstraq
npm ci
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### Build and check

| Command | Purpose |
| --- | --- |
| `npm run build` | Type-check the project and build static files into `dist/`. |
| `npm run preview` | Preview the production build locally. |
| `npm run lint` | Run ESLint. |
| `npm audit` | Check dependencies for known security advisories. |
| `npm run localdev` | Expose the development server to the local network for testing; use only on a trusted network. |

The `dist/` output can be served by a static web host; no application server is required.

## How to use

1. Choose a local video file and pause or seek to the frame where tracking should begin.
2. Optionally choose **Change Origin**, then click a reference point in the video.
3. For manual tracking, click the object on each successive frame.
4. For automatic tracking, open **Autotrack**, choose **Rectangle** or **Oval**, and drag a tight region around the object. Playback starts automatically at a reduced speed as the tracker follows the object.
5. If tracking is lost, click the object's new position to resume, or drag a new region. Select **Stop Tracking** when finished.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| ← / → | Step backward or forward by one estimated frame |
| J / K | Seek backward or forward by about 0.33 seconds (roughly ten frames at 30 FPS) |
| Esc | Cancel the active tracking-region selection |

Shortcuts work when the video player has focus, rather than an input control.

## Technology and implementation

- **React and TypeScript** — interface, application state, and tracking logic.
- **Vite** — development server and production build tooling.
- **Tailwind CSS and daisyUI** — user interface styling.
- **HTML video, Canvas/ImageData, and SVG** — local video playback, pixel sampling, and annotation overlays.
- **OpenCV.js** (`@techstark/opencv-js`) — installed as a dependency, but not imported by the current tracking implementation.

The autotracker extracts a template from the selected region of one video frame, then searches nearby positions in subsequent frames using RGB sum of squared differences (SSD). Oval selection applies an elliptical mask to the template. The match center is stored as a position for the estimated frame, and low-confidence matches pause playback for correction.

## Project structure

```text
physicstraq/
├── public/                          # Static assets
├── src/
│   ├── main.tsx                     # React entry point
│   ├── App.tsx                      # Video loading and annotation/origin state
│   ├── index.css                    # Tailwind CSS and daisyUI setup
│   └── app/
│       ├── Player.tsx               # Video player and tracking interaction
│       ├── Player/
│       │   ├── components/
│       │   │   ├── AnnotationOverlay.tsx  # SVG axes and frame markers
│       │   │   └── PlayerControls.tsx     # Timeline, playback, and zoom
│       │   ├── hooks/
│       │   │   ├── useAutotracker.ts      # Tracking selection and loop
│       │   │   ├── useFrameDetection.ts   # Frame-rate estimation
│       │   │   └── useZoomPan.ts          # Zoom and touch gestures
│       │   ├── utils/
│       │   │   └── trackerUtils.ts       # Template extraction and matching
│       │   └── utils.ts                  # Time, frame, and scale helpers
│       └── components/
│           └── Dialog.tsx           # Reusable modal dialog
├── docs/                            # README demonstration image
├── package.json                     # Dependencies and scripts
├── vite.config.ts                   # Vite plugin configuration
├── tsconfig*.json                   # TypeScript configuration
└── eslint.config.js                 # Lint rules
```

## Current limitations

- Frame-rate detection is heuristic and currently capped at 30 FPS. Frame labels and stepping are not guaranteed to be exact, especially for higher or variable frame rates.
- Template matching works best with a small, distinctive object that remains visually similar between frames. Occlusion, rotation, lighting changes, or a large search region can reduce accuracy or performance.
- Positions are recorded in video-image coordinates; the reference origin is a visual overlay. Physical-unit calibration, velocity/acceleration calculations, data export, and persistent project storage are not implemented.
- Annotations are held in memory and are lost when the page is reloaded. Browser video format support varies.

## License

The application's About dialog identifies the project as MIT-licensed and credits g6intdev (2025). A standalone `LICENSE` file has not yet been added to the repository.
