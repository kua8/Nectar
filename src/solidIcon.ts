import { useState, type SyntheticEvent } from "react";

const cache = new Map<string, boolean>();

function hasOpaqueCorners(img: HTMLImageElement): boolean {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    return [[0, 0], [15, 0], [0, 15], [15, 15]].every(([x, y]) => data[(y * 16 + x) * 4 + 3] > 235);
  } catch {
    return false;
  }
}

/** Whether an icon is a full square, which needs its corners rounded. Known once the image has loaded. */
export function useSolidIcon(src: string | undefined) {
  const [, setChecked] = useState<string>();
  const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    if (!src) return;
    if (!cache.has(src)) cache.set(src, hasOpaqueCorners(e.currentTarget));
    setChecked(src);
  };
  return [src ? cache.get(src) ?? false : false, onLoad] as const;
}
