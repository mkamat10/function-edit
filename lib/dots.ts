import type { Box } from "./types";

export interface DotPosition {
  /** Center, in px from the photo's top-left corner. */
  x: number;
  y: number;
}

/**
 * Places a dot at the center of each box, then nudges dots apart until no two
 * are closer than `minGap` px (center to center), keeping them inside the photo.
 */
export function layoutDots(
  boxes: Box[],
  width: number,
  height: number,
  dotSize: number,
  minGap = dotSize + 6,
): DotPosition[] {
  const r = dotSize / 2;
  const clampX = (x: number) => Math.min(width - r, Math.max(r, x));
  const clampY = (y: number) => Math.min(height - r, Math.max(r, y));
  const dots = boxes.map((b) => ({
    x: clampX(((b.x1 + b.x2) / 2) * width),
    y: clampY(((b.y1 + b.y2) / 2) * height),
  }));

  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        let dx = dots[j].x - dots[i].x;
        let dy = dots[j].y - dots[i].y;
        let dist = Math.hypot(dx, dy);
        if (dist >= minGap) continue;
        if (dist < 0.01) {
          // Same spot: pick a direction from the pair's indexes so it's stable.
          const angle = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          dist = 1;
        }
        const push = (minGap - dist) / 2 + 0.5;
        const ux = dx / dist;
        const uy = dy / dist;
        dots[i].x = clampX(dots[i].x - ux * push);
        dots[i].y = clampY(dots[i].y - uy * push);
        dots[j].x = clampX(dots[j].x + ux * push);
        dots[j].y = clampY(dots[j].y + uy * push);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return dots;
}
