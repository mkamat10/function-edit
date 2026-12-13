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

/** Opens the original, full-resolution photo the user chose. */
export async function loadOriginal(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    // Make sure it's decoded before the object URL goes away.
    if (img.decode) await img.decode().catch(() => undefined);
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Draws part of an image (a box in fractions; whole image by default) into a
 * JPEG whose long edge is at most `maxEdge` px.
 */
function renderRegion(img: HTMLImageElement, box: Box | null, maxEdge: number, quality = 0.85): PreparedPhoto {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const b = box ?? { x1: 0, y1: 0, x2: 1, y2: 1 };
  const sx = b.x1 * W;
  const sy = b.y1 * H;
  const sw = Math.max(1, (b.x2 - b.x1) * W);
  const sh = Math.max(1, (b.y2 - b.y1) * H);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't process this photo.");
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl, base64: dataUrl.split(",")[1], width, height };
}

/** Resizes a photo in the browser so its long edge is at most `maxEdge` px. */
export function preparePhoto(original: HTMLImageElement, maxEdge = 1600): PreparedPhoto {
  return renderRegion(original, null, maxEdge);
}

/** Grows a person's box by a margin on every side (fractions), clamped to the photo. */
export function withMargin(box: Box, margin = 0.08): Box {
  const mx = Math.max((box.x2 - box.x1) * margin, 0.01);
  const my = Math.max((box.y2 - box.y1) * margin, 0.01);
  return {
    x1: Math.max(0, box.x1 - mx),
    y1: Math.max(0, box.y1 - my),
    x2: Math.min(1, box.x2 + mx),
    y2: Math.min(1, box.y2 + my),
  };
}

/**
 * Crops one person out of the full-resolution original, so small details like
 * jewelry keep as many pixels as possible. Long edge at most `maxEdge` px.
 */
export function cropPerson(original: HTMLImageElement, cropBox: Box, maxEdge = 1600): PreparedPhoto {
  return renderRegion(original, cropBox, maxEdge, 0.88);
}

/** Converts a box that is in fractions of a crop into fractions of the full photo. */
export function cropBoxToPhoto(inner: Box, crop: Box): Box {
  const w = crop.x2 - crop.x1;
  const h = crop.y2 - crop.y1;
  return {
    x1: crop.x1 + inner.x1 * w,
    y1: crop.y1 + inner.y1 * h,
    x2: crop.x1 + inner.x2 * w,
    y2: crop.y1 + inner.y2 * h,
  };
}

/** Draws numbered outlines around people onto the photo, for the AI to read. */
export async function annotatePeople(photo: PreparedPhoto, boxes: Box[]): Promise<PreparedPhoto> {
  const img = await loadImage(photo.dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = photo.width;
  canvas.height = photo.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return photo;
  ctx.drawImage(img, 0, 0);
  const line = Math.max(3, Math.round(Math.max(photo.width, photo.height) / 300));
  const font = Math.max(22, Math.round(Math.max(photo.width, photo.height) / 32));
  boxes.forEach((b, i) => {
    const x = b.x1 * photo.width;
    const y = b.y1 * photo.height;
    ctx.lineWidth = line;
    ctx.strokeStyle = "#ffffff";
    ctx.strokeRect(x, y, (b.x2 - b.x1) * photo.width, (b.y2 - b.y1) * photo.height);
    ctx.lineWidth = Math.max(1, line - 2);
    ctx.strokeStyle = "#b0285f";
    ctx.strokeRect(x, y, (b.x2 - b.x1) * photo.width, (b.y2 - b.y1) * photo.height);
    // Number label in the top-left corner of the box.
    const label = String(i + 1);
    ctx.font = `bold ${font}px sans-serif`;
    const pad = font * 0.3;
    const w = ctx.measureText(label).width + pad * 2;
    ctx.fillStyle = "#2a1420";
    ctx.fillRect(x, y, w, font + pad);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.fillText(label, x + pad, y + pad / 2);
  });
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { dataUrl, base64: dataUrl.split(",")[1], width: photo.width, height: photo.height };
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
