import { BLOCK_DEFS, BlockId, PLACEABLE_BLOCKS } from './blocks';

export const ATLAS_TILES_PER_ROW = 16;
export const TILE_SIZE = 16;
export const ATLAS_SIZE = ATLAS_TILES_PER_ROW * TILE_SIZE; // 256x256

function seededRand(x: number, y: number, salt: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function paintTile(
  ctx: CanvasRenderingContext2D,
  tileIndex: number,
  pixelFn: (px: number, py: number) => [number, number, number, number],
): void {
  const tx = (tileIndex % ATLAS_TILES_PER_ROW) * TILE_SIZE;
  const ty = Math.floor(tileIndex / ATLAS_TILES_PER_ROW) * TILE_SIZE;
  const imgData = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  const d = imgData.data;

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const [r, g, b, a] = pixelFn(x, y);
      const idx = (y * TILE_SIZE + x) * 4;
      d[idx] = clampByte(r);
      d[idx + 1] = clampByte(g);
      d[idx + 2] = clampByte(b);
      d[idx + 3] = clampByte(a);
    }
  }
  ctx.putImageData(imgData, tx, ty);
}

export function buildTextureAtlasCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  // 0: Grass Top
  paintTile(ctx, 0, (x, y) => {
    const n = seededRand(x, y, 11);
    const blade = seededRand(x >> 1, y, 19);
    const g = 132 + n * 38 + blade * 16;
    return [72 + n * 24, g, 54 + n * 18, 255];
  });

  // 1: Grass Side
  paintTile(ctx, 1, (x, y) => {
    const fringe = 2 + Math.floor(seededRand(x, 0, 29) * 3);
    if (y <= fringe) {
      const n = seededRand(x, y, 13);
      return [76 + n * 24, 142 + n * 34, 58 + n * 16, 255];
    }
    const n = seededRand(x, y, 31);
    const pebble = seededRand(x, y, 37) > 0.9 ? -18 : 0;
    return [128 + n * 28 + pebble, 88 + n * 20 + pebble, 56 + n * 16 + pebble, 255];
  });

  // 2: Dirt
  paintTile(ctx, 2, (x, y) => {
    const n = seededRand(x, y, 41);
    const speck = seededRand(x, y, 43) > 0.88 ? -20 : 0;
    return [126 + n * 30 + speck, 86 + n * 22 + speck, 54 + n * 16 + speck, 255];
  });

  // 3: Stone
  paintTile(ctx, 3, (x, y) => {
    const n = seededRand(x, y, 53);
    const streak = seededRand(x >> 1, y, 59) * 18;
    const base = 112 + n * 24 + streak;
    return [base, base + 2, base + 5, 255];
  });

  // 4: Cobblestone
  paintTile(ctx, 4, (x, y) => {
    const mortar =
      y === 0 || y === 5 || y === 10 ||
      (x === 0 && y < 5) ||
      (x === 8 && y < 10) ||
      (x === 4 && y >= 5 && y < 10) ||
      (x === 12 && y >= 10);
    const n = seededRand(x, y, 67);
    if (mortar) {
      const m = 66 + n * 16;
      return [m, m + 1, m + 3, 255];
    }
    const stone = 104 + seededRand(x >> 2, y >> 2, 71) * 36 + n * 16;
    return [stone, stone + 2, stone + 4, 255];
  });

  // 5: Oak Log Top (rings)
  paintTile(ctx, 5, (x, y) => {
    const dx = Math.abs(x - 7.5);
    const dy = Math.abs(y - 7.5);
    const dist = Math.max(dx, dy);
    if (dist > 6.3) {
      const n = seededRand(x, y, 81);
      return [84 + n * 22, 60 + n * 16, 36 + n * 10, 255];
    }
    const ring = Math.floor(dist) % 2 === 0 ? 16 : -6;
    const n = seededRand(x, y, 83) * 14;
    return [176 + ring + n, 138 + ring + n * 0.8, 86 + ring + n * 0.5, 255];
  });

  // 6: Oak Log Side (bark)
  paintTile(ctx, 6, (x, y) => {
    const ridge = (x % 3 === 0 ? -14 : 8) + seededRand(x, y >> 1, 97) * 20;
    const n = seededRand(x, y, 101) * 14;
    return [96 + ridge + n, 68 + ridge * 0.8 + n * 0.8, 42 + ridge * 0.5 + n * 0.5, 255];
  });

  // 7: Oak Planks
  paintTile(ctx, 7, (x, y) => {
    const seam = y % 4 === 0 || (x === 0 && y < 8) || (x === 8 && y >= 8);
    if (seam) {
      return [116, 84, 48, 255];
    }
    const grain = seededRand(x >> 1, y, 109) * 18;
    const plankTint = ((y >> 2) % 2 === 0 ? 8 : -6);
    return [180 + grain + plankTint, 140 + grain * 0.8 + plankTint, 88 + grain * 0.5 + plankTint, 255];
  });

  // 8: Oak Leaves (crisp cutout alpha texture)
  paintTile(ctx, 8, (x, y) => {
    const gap = seededRand(x, y, 127);
    if (gap < 0.22) {
      return [0, 0, 0, 0];
    }
    const shade = seededRand(x, y, 131);
    return [36 + shade * 28, 98 + shade * 46, 32 + shade * 24, 255];
  });

  // 9: Sand
  paintTile(ctx, 9, (x, y) => {
    const n = seededRand(x, y, 149);
    const sparkle = seededRand(x, y, 151) > 0.9 ? 14 : 0;
    return [216 + n * 22 + sparkle, 200 + n * 20 + sparkle, 148 + n * 18 + sparkle, 255];
  });

  // 10: Glass
  paintTile(ctx, 10, (x, y) => {
    const border = x === 0 || y === 0 || x === 15 || y === 15;
    if (border) {
      return [186, 224, 236, 255];
    }
    const glint =
      (x + y === 5 || x + y === 6 || (x === 3 && y === 3) || (x === 11 && y === 11));
    if (glint) {
      return [230, 248, 255, 220];
    }
    return [140, 210, 232, 68];
  });

  // 11: Brick
  paintTile(ctx, 11, (x, y) => {
    const row = Math.floor(y / 4);
    const offset = (row % 2) * 4;
    const mortar = y % 4 === 0 || (x + offset) % 8 === 0;
    if (mortar) {
      const m = 186 + seededRand(x, y, 163) * 16;
      return [m, m - 4, m - 8, 255];
    }
    const n = seededRand(x, y, 167);
    const brickVar = seededRand((x + offset) >> 3, row, 173) * 26;
    return [148 + n * 24 + brickVar, 66 + n * 16 + brickVar * 0.4, 54 + n * 12 + brickVar * 0.3, 255];
  });

  // 12: Glowstone
  paintTile(ctx, 12, (x, y) => {
    const edge = x === 0 || y === 0 || x === 15 || y === 15;
    if (edge) {
      return [168, 118, 52, 255];
    }
    const n = seededRand(x, y, 181);
    const core = Math.hypot(x - 7.5, y - 7.5) < 5.5 ? 24 : 0;
    return [236 + core, 190 + n * 42 + core, 96 + n * 48 + core, 255];
  });

  // 13: Water
  paintTile(ctx, 13, (x, y) => {
    const ripple = Math.sin((x + y) * 0.65) * 12 + seededRand(x, y, 193) * 16;
    return [36 + ripple * 0.4, 114 + ripple, 214 + ripple * 0.8, 195];
  });

  // 14: Bedrock
  paintTile(ctx, 14, (x, y) => {
    const n = seededRand(x, y, 211);
    const c = 28 + n * 44;
    return [c, c, c + 4, 255];
  });

  // 15: Snow Top
  paintTile(ctx, 15, (x, y) => {
    const n = seededRand(x, y, 223);
    return [234 + n * 18, 240 + n * 14, 248 + n * 7, 255];
  });

  // 16: Snow Grass Side
  paintTile(ctx, 16, (x, y) => {
    const fringe = 2 + Math.floor(seededRand(x, 0, 229) * 3);
    if (y <= fringe) {
      const n = seededRand(x, y, 233);
      return [232 + n * 20, 238 + n * 16, 246 + n * 9, 255];
    }
    const n = seededRand(x, y, 31);
    return [126 + n * 28, 86 + n * 20, 54 + n * 16, 255];
  });

  return canvas;
}

export function uploadAtlasTexture(
  gl: WebGL2RenderingContext,
  atlasCanvas: HTMLCanvasElement,
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// Render crisp 2D isometric block icons for the hotbar directly from the generated atlas
export function generateHotbarIcons(atlasCanvas: HTMLCanvasElement): Record<number, string> {
  const icons: Record<number, string> = {};
  const size = 48;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const drawTile = (tileIdx: number) => {
    const sx = (tileIdx % ATLAS_TILES_PER_ROW) * TILE_SIZE;
    const sy = Math.floor(tileIdx / ATLAS_TILES_PER_ROW) * TILE_SIZE;
    return { sx, sy };
  };

  for (const blockId of PLACEABLE_BLOCKS) {
    const def = BLOCK_DEFS[blockId];
    ctx.clearRect(0, 0, size, size);

    // Draw isometric 3-face cube using affine transforms on canvas
    const cx = 24;
    const cy = 24;
    const r = 16;
    const h = 9;

    // Top face
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.9, cy - r + h);
    ctx.lineTo(cx, cy - r + h * 2);
    ctx.lineTo(cx - r * 0.9, cy - r + h);
    ctx.closePath();
    ctx.clip();
    const topSrc = drawTile(def.tileTop);
    ctx.setTransform(0.9, 0.5625, -0.9, 0.5625, cx, cy - r);
    ctx.drawImage(atlasCanvas, topSrc.sx, topSrc.sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
    ctx.restore();

    // Left face
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.9, cy - r + h);
    ctx.lineTo(cx, cy - r + h * 2);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.9, cy + r - h);
    ctx.closePath();
    ctx.clip();
    const sideSrc = drawTile(def.tileSide);
    ctx.setTransform(0.9, 0.5625, 0, 1.125, cx - r * 0.9, cy - r + h);
    ctx.drawImage(atlasCanvas, sideSrc.sx, sideSrc.sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    ctx.restore();

    // Right face
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r + h * 2);
    ctx.lineTo(cx + r * 0.9, cy - r + h);
    ctx.lineTo(cx + r * 0.9, cy + r - h);
    ctx.lineTo(cx, cy + r);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(0.9, -0.5625, 0, 1.125, cx, cy - r + h * 2);
    ctx.drawImage(atlasCanvas, sideSrc.sx, sideSrc.sy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    ctx.restore();

    icons[blockId] = c.toDataURL();
  }

  return icons;
}

export function generateTileDataUrls(atlasCanvas: HTMLCanvasElement): Record<number, string> {
  const tiles: Record<number, string> = {};
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  for (let idx = 0; idx <= 16; idx++) {
    const sx = (idx % ATLAS_TILES_PER_ROW) * TILE_SIZE;
    const sy = Math.floor(idx / ATLAS_TILES_PER_ROW) * TILE_SIZE;
    ctx.clearRect(0, 0, 48, 48);
    ctx.drawImage(atlasCanvas, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, 48, 48);
    tiles[idx] = c.toDataURL();
  }
  return tiles;
}
