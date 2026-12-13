import type { Box } from "./types";

export interface PreparedPhoto {
  /** JPEG data URL, long edge at most `maxEdge`. */
  dataUrl: string;
  /** Base64 JPEG without the data URL prefix. */
  base64: string;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This photo couldn't be opened. Try a JPEG or PNG."));
    img.src = src;
  });
}

/** Resizes a photo in the browser so its long edge is at most `maxEdge` px. */
export async function preparePhoto(file: File, maxEdge = 1600): Promise<PreparedPhoto> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser couldn't process this photo.");
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { dataUrl, base64: dataUrl.split(",")[1], width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Crops a box (fractions) out of a photo into a small JPEG thumbnail. */
export async function cropThumbnail(photoDataUrl: string, box: Box | null, maxEdge = 320): Promise<string> {
  const img = await loadImage(photoDataUrl);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  // Pad the box a little so the piece isn't cut tight.
  const pad = 0.03;
  const b = box ?? { x1: 0, y1: 0, x2: 1, y2: 1 };
  const x1 = Math.max(0, b.x1 - pad) * W;
  const y1 = Math.max(0, b.y1 - pad) * H;
  const x2 = Math.min(1, b.x2 + pad) * W;
  const y2 = Math.min(1, b.y2 + pad) * H;
  const sw = Math.max(1, x2 - x1);
  const sh = Math.max(1, y2 - y1);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return photoDataUrl;
  ctx.drawImage(img, x1, y1, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75);
}
