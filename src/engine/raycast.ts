import { BLOCK_DEFS, BlockId } from './blocks';

export interface RaycastHit {
  bx: number;
  by: number;
  bz: number;
  nx: number;
  ny: number;
  nz: number;
  block: BlockId;
  distance: number;
}

// Fast 3D Amanatides-Woo DDA voxel traversal raycaster
export function raycastVoxel(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDistance: number,
  getBlock: (x: number, y: number, z: number) => BlockId,
): RaycastHit | null {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  dx /= len;
  dy /= len;
  dz /= len;

  let bx = Math.floor(ox);
  let by = Math.floor(oy);
  let bz = Math.floor(oz);

  const stepX = dx >= 0 ? 1 : -1;
  const stepY = dy >= 0 ? 1 : -1;
  const stepZ = dz >= 0 ? 1 : -1;

  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : 1e30;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : 1e30;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : 1e30;

  let tMaxX =
    dx > 0
      ? (bx + 1 - ox) * tDeltaX
      : dx < 0
        ? (ox - bx) * tDeltaX
        : 1e30;
  let tMaxY =
    dy > 0
      ? (by + 1 - oy) * tDeltaY
      : dy < 0
        ? (oy - by) * tDeltaY
        : 1e30;
  let tMaxZ =
    dz > 0
      ? (bz + 1 - oz) * tDeltaZ
      : dz < 0
        ? (oz - bz) * tDeltaZ
        : 1e30;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let dist = 0;

  for (let i = 0; i < 128; i++) {
    const block = getBlock(bx, by, bz);
    if (block !== BlockId.AIR && !BLOCK_DEFS[block].isWater) {
      return { bx, by, bz, nx, ny, nz, block, distance: dist };
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        dist = tMaxX;
        if (dist > maxDistance) break;
        bx += stepX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDistance) break;
        bz += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        dist = tMaxY;
        if (dist > maxDistance) break;
        by += stepY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDistance) break;
        bz += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
  }

  return null;
}
