export type Template = ImageData & {
  mask?: Uint8Array; // 0 or 1 per pixel, flattened
};

export type Point = {
  x: number;
  y: number;
};

export type MatchResult = {
  x: number;
  y: number;
  confidence: number; // 0 to 1
};

/**
 * Extracts a region from the video as ImageData to act as a template.
 */
export function extractTemplate(
  video: HTMLVideoElement,
  roi: { x: number; y: number; width: number; height: number },
  aspect: { w: number; h: number },
  shape: 'rectangle' | 'oval' = 'rectangle'
): Template | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      console.error("Autotracker: Failed to get 2D context");
      return null;
    }

    ctx.drawImage(video, 0, 0);

    // Convert normalized/aspect coords to pixels
    // ROI coming in might be in "aspect units" from the player,
    // we need to convert to video pixel coordinates.
    const scaleX = video.videoWidth / aspect.w;
    const scaleY = video.videoHeight / aspect.h;

    const pxX = Math.floor(roi.x * scaleX);
    const pxY = Math.floor(roi.y * scaleY);
    const pxW = Math.floor(roi.width * scaleX);
    const pxH = Math.floor(roi.height * scaleY);

    if (pxW <= 0 || pxH <= 0 || pxX < 0 || pxY < 0) {
      console.warn("Autotracker: Invalid ROI dimensions (pixels)", { pxX, pxY, pxW, pxH });
      return null;
    }
    // Safety check bounds
    if (pxX + pxW > canvas.width || pxY + pxH > canvas.height) {
      console.warn("Autotracker: ROI out of bounds", { pxX, pxY, pxW, pxH, canvasW: canvas.width, canvasH: canvas.height });
      return null;
    }

    const data = ctx.getImageData(pxX, pxY, pxW, pxH) as Template;

    if (shape === 'oval') {
      const mask = new Uint8Array(pxW * pxH);
      const centerX = pxW / 2;
      const centerY = pxH / 2;
      const radiusX = pxW / 2;
      const radiusY = pxH / 2;

      for (let y = 0; y < pxH; y++) {
        for (let x = 0; x < pxW; x++) {
          // Normalized distance from center
          const dx = (x - centerX) / radiusX;
          const dy = (y - centerY) / radiusY;
          // Check if inside ellipse: x^2/a^2 + y^2/b^2 <= 1
          if (dx * dx + dy * dy <= 1) {
            mask[y * pxW + x] = 1;
          } else {
            mask[y * pxW + x] = 0;
          }
        }
      }
      data.mask = mask;
    }

    console.log("Autotracker: Template extracted successfully", { w: pxW, h: pxH, shape });
    return data;
  } catch (e) {
    console.error("Autotracker: Error extracting template", e);
    return null;
  }
}

/**
 * Finds the template in the current frame within a search window around lastKnownPos.
 * Uses Sum of Squared Differences (SSD).
 */
export function findTemplate(
  video: HTMLVideoElement,
  template: Template,
  lastKnownPos: Point, // in aspect units
  aspect: { w: number; h: number },
  searchWindowSize: number = 100 // pixels
): MatchResult | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0);

    const scaleX = video.videoWidth / aspect.w;
    const scaleY = video.videoHeight / aspect.h;

    // Center of the search window in pixels
    const centerX = lastKnownPos.x * scaleX;
    const centerY = lastKnownPos.y * scaleY;

    // Search bounds (in pixels)
    // We search a region around the center
    // Dynamic search window size based on template size
    // Ensure we look at least a bit outside the template
    const dynamicSearchSize = Math.max(searchWindowSize, Math.max(template.width, template.height) * 2 + 50);

    const startX = Math.max(0, Math.floor(centerX - dynamicSearchSize / 2));
    const startY = Math.max(0, Math.floor(centerY - dynamicSearchSize / 2));
    const endX = Math.min(
      canvas.width,
      Math.floor(centerX + dynamicSearchSize / 2)
    );
    const endY = Math.min(
      canvas.height,
      Math.floor(centerY + dynamicSearchSize / 2)
    );

    const searchWidth = endX - startX;
    const searchHeight = endY - startY;

    if (searchWidth < template.width || searchHeight < template.height) {
      // Search window smaller than template, can't find it.
      return null;
    }

    const searchData = ctx.getImageData(startX, startY, searchWidth, searchHeight);

    // Naive SSD Implementation
    // Optimization: Could use integral images or FFT for larger templates,
    // but for small ROIs (pendulums) in a small window, this is fast enough.

    let minSSD = Infinity;
    let bestX = 0;
    let bestY = 0;

    const tWidth = template.width;
    const tHeight = template.height;
    const tData = template.data;
    const sData = searchData.data;
    const sWidth = searchData.width;

    // Iterate over possible top-left corners in the search region
    for (let y = 0; y <= searchHeight - tHeight; y++) {
      for (let x = 0; x <= searchWidth - tWidth; x++) {
        let currentSSD = 0;

        // Compute SSD for this position
        // Optimization: Early exit if SSD exceeds minSSD
        let match = true;
        let pixelCount = 0;
        const mask = template.mask;

        for (let ty = 0; ty < tHeight; ty++) {
          for (let tx = 0; tx < tWidth; tx++) {
            // Template pixel index
            const tIdx = (ty * tWidth + tx) * 4;
            const maskIdx = ty * tWidth + tx;

            // If mask exists and pixel is outside, skip
            if (mask && mask[maskIdx] === 0) continue;

            const sIdx = ((y + ty) * sWidth + (x + tx)) * 4;

            // Gray scale conversion for comparison is often better/faster,
            // but let's do simple RGB diff
            const dr = tData[tIdx] - sData[sIdx];
            const dg = tData[tIdx + 1] - sData[sIdx + 1];
            const db = tData[tIdx + 2] - sData[sIdx + 2];

            currentSSD += dr * dr + dg * dg + db * db;
            pixelCount++;

            if (currentSSD > minSSD) {
              match = false;
              break;
            }
          }
          if (!match) break;
        }

        if (match && currentSSD < minSSD) {
          minSSD = currentSSD;
          bestX = x;
          bestY = y;
        }
      }
    }

    // Calculate confidence
    // Max possible SSD per pixel is 255^2 * 3
    // Normalized SSD: average difference per pixel
    // Actually, pixelCount is constant for a given template shape (sum of 1s in mask)
    // Let's compute it once
    let validPixels = 0;
    if (template.mask) {
      // count 1s
      for (let i = 0; i < template.mask.length; i++) if (template.mask[i]) validPixels++;
    } else {
      validPixels = tWidth * tHeight;
    }

    if (validPixels === 0) return null;

    const avgSSD = minSSD / validPixels;
    // Convert to a 0-1 confidence.
    // If avgSSD is 0 (perfect match), confidence is 1.
    // If avgSSD is huge (e.g. > 10000?), confidence is low.
    // Heuristic: map 0-8000 range to 1-0 roughly.
    // 50^2 * 3 = 7500. A variance of 50 per channel is quite a lot.
    const confidence = Math.max(0, 1 - avgSSD / 8000);

    // Return best position in aspect coordinates
    // bestX/Y are relative to the startX/startY of the crop
    const foundPxX = startX + bestX;
    const foundPxY = startY + bestY;

    // We want the CENTER of the matched template, not top-left
    const centerPxX = foundPxX + tWidth / 2;
    const centerPxY = foundPxY + tHeight / 2;

    return {
      x: (centerPxX / video.videoWidth) * aspect.w,
      y: (centerPxY / video.videoHeight) * aspect.h,
      confidence,
    };
  } catch (e) {
    console.error("Autotracker: Error searching template", e);
    return null;
  }
}
