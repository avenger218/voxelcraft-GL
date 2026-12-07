import { BLOCK_DEFS, BlockId } from './blocks';

export const CHUNK_SIZE = 16;
export const SECTION_HEIGHT = 16;
export const BYTES_PER_VERTEX = 12;

export interface MeshBuffers {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ebo: WebGLBuffer;
  indexCount: number;
  indexType: number;
}

export interface SectionMeshStats {
  solidVertices: number;
  solidTriangles: number;
  waterTriangles: number;
  culledFaces: number;
}

export interface ChunkSectionRender {
  sy: number;
  solidMesh: MeshBuffers | null;
  waterMesh: MeshBuffers | null;
  dirty: boolean;
  stats: SectionMeshStats;
}

export class MeshScratchBuffers {
  solidVerts = new Uint8Array(32768 * BYTES_PER_VERTEX);
  solidIndices = new Uint32Array(32768 * 6);
  waterVerts = new Uint8Array(8192 * BYTES_PER_VERTEX);
  waterIndices = new Uint32Array(8192 * 6);

  // Greedy mask for a 16x16 section face slice
  mask = new Int32Array(CHUNK_SIZE * SECTION_HEIGHT);

  ensureSolidVertexCapacity(vertexCount: number): void {
    const needed = vertexCount * BYTES_PER_VERTEX;
    if (needed > this.solidVerts.length) {
      const next = new Uint8Array(Math.max(needed, this.solidVerts.length * 2));
      next.set(this.solidVerts);
      this.solidVerts = next;
    }
  }

  ensureSolidIndexCapacity(indexCount: number): void {
    if (indexCount > this.solidIndices.length) {
      const next = new Uint32Array(Math.max(indexCount, this.solidIndices.length * 2));
      next.set(this.solidIndices);
      this.solidIndices = next;
    }
  }

  ensureWaterVertexCapacity(vertexCount: number): void {
    const needed = vertexCount * BYTES_PER_VERTEX;
    if (needed > this.waterVerts.length) {
      const next = new Uint8Array(Math.max(needed, this.waterVerts.length * 2));
      next.set(this.waterVerts);
      this.waterVerts = next;
    }
  }

  ensureWaterIndexCapacity(indexCount: number): void {
    if (indexCount > this.waterIndices.length) {
      const next = new Uint32Array(Math.max(indexCount, this.waterIndices.length * 2));
      next.set(this.waterIndices);
      this.waterIndices = next;
    }
  }
}

export class Chunk {
  readonly cx: number;
  readonly cz: number;
  readonly height: number;
  readonly numSections: number;
  readonly blocks: Uint8Array;
  readonly sections: ChunkSectionRender[];
  // Per-section quick flags: count of non-air blocks and count of opaque solid blocks
  readonly sectionNonAir: Uint16Array;
  readonly sectionOpaque: Uint16Array;

  minY: number;
  maxY = 0;

  constructor(cx: number, cz: number, height: number) {
    this.cx = cx;
    this.cz = cz;
    this.height = height;
    this.numSections = Math.ceil(height / SECTION_HEIGHT);
    this.minY = height - 1;
    this.blocks = new Uint8Array(CHUNK_SIZE * height * CHUNK_SIZE);
    this.sectionNonAir = new Uint16Array(this.numSections);
    this.sectionOpaque = new Uint16Array(this.numSections);
    this.sections = Array.from({ length: this.numSections }, (_, sy) => ({
      sy,
      solidMesh: null,
      waterMesh: null,
      dirty: true,
      stats: {
        solidVertices: 0,
        solidTriangles: 0,
        waterTriangles: 0,
        culledFaces: 0,
      },
    }));
  }

  get dirty(): boolean {
    for (let i = 0; i < this.sections.length; i++) {
      if (this.sections[i].dirty) return true;
    }
    return false;
  }

  set dirty(val: boolean) {
    for (let i = 0; i < this.sections.length; i++) {
      this.sections[i].dirty = val;
    }
  }

  markSectionDirty(sy: number): void {
    if (sy >= 0 && sy < this.numSections) {
      this.sections[sy].dirty = true;
    }
  }

  getLocal(lx: number, y: number, lz: number): BlockId {
    if (y < 0 || y >= this.height) return BlockId.AIR;
    return this.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
  }

  setLocal(lx: number, y: number, lz: number, id: BlockId): void {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= this.height) {
      return;
    }
    const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
    const prev = this.blocks[idx] as BlockId;
    if (prev === id) return;

    this.blocks[idx] = id;
    const sy = y >> 4;

    if (prev !== BlockId.AIR) {
      this.sectionNonAir[sy]--;
      if (OCCLUDING_TABLE[prev]) this.sectionOpaque[sy]--;
    }
    if (id !== BlockId.AIR) {
      this.sectionNonAir[sy]++;
      if (OCCLUDING_TABLE[id]) this.sectionOpaque[sy]++;
      if (y < this.minY) this.minY = y;
      if (y > this.maxY) this.maxY = y;
    }

    this.sections[sy].dirty = true;
    const localY = y & 15;
    if (localY === 0 && sy > 0) this.sections[sy - 1].dirty = true;
    if (localY === 15 && sy + 1 < this.numSections) this.sections[sy + 1].dirty = true;
  }

  getTotalStats(): SectionMeshStats {
    let solidVertices = 0;
    let solidTriangles = 0;
    let waterTriangles = 0;
    let culledFaces = 0;
    for (let i = 0; i < this.sections.length; i++) {
      const s = this.sections[i].stats;
      solidVertices += s.solidVertices;
      solidTriangles += s.solidTriangles;
      waterTriangles += s.waterTriangles;
      culledFaces += s.culledFaces;
    }
    return { solidVertices, solidTriangles, waterTriangles, culledFaces };
  }

  dispose(gl: WebGL2RenderingContext): void {
    for (let i = 0; i < this.sections.length; i++) {
      const sec = this.sections[i];
      if (sec.solidMesh) {
        gl.deleteVertexArray(sec.solidMesh.vao);
        gl.deleteBuffer(sec.solidMesh.vbo);
        gl.deleteBuffer(sec.solidMesh.ebo);
        sec.solidMesh = null;
      }
      if (sec.waterMesh) {
        gl.deleteVertexArray(sec.waterMesh.vao);
        gl.deleteBuffer(sec.waterMesh.vbo);
        gl.deleteBuffer(sec.waterMesh.ebo);
        sec.waterMesh = null;
      }
    }
  }
}

export interface ChunkNeighbors {
  posX?: Chunk;
  negX?: Chunk;
  posZ?: Chunk;
  negZ?: Chunk;
}

const OCCLUDING_TABLE = new Uint8Array(32);
const TRANSPARENT_TABLE = new Uint8Array(32);
const TILE_TOP = new Uint8Array(32);
const TILE_BOTTOM = new Uint8Array(32);
const TILE_SIDE = new Uint8Array(32);
const EMISSIVE_TABLE = new Uint8Array(32);

for (const key of Object.keys(BLOCK_DEFS)) {
  const id = Number(key) as BlockId;
  const def = BLOCK_DEFS[id];
  TRANSPARENT_TABLE[id] = def.transparent ? 1 : 0;
  OCCLUDING_TABLE[id] = def.solid && !def.transparent ? 1 : 0;
  TILE_TOP[id] = def.tileTop;
  TILE_BOTTOM[id] = def.tileBottom;
  TILE_SIDE[id] = def.tileSide;
  EMISSIVE_TABLE[id] = Math.round((def.emissive ?? 0) * 255);
}

function getFastBlock(
  chunk: Chunk,
  neighbors: ChunkNeighbors,
  lx: number,
  y: number,
  lz: number,
): BlockId {
  if (y < 0 || y >= chunk.height) return BlockId.AIR;
  if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
    return chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
  }
  let target: Chunk | undefined = chunk;
  let tx = lx;
  let tz = lz;
  if (lx < 0) {
    target = neighbors.negX;
    tx = lx + CHUNK_SIZE;
  } else if (lx >= CHUNK_SIZE) {
    target = neighbors.posX;
    tx = lx - CHUNK_SIZE;
  }
  if (!target) return BlockId.AIR;
  if (lz < 0) {
    if (lx < 0 || lx >= CHUNK_SIZE) return BlockId.AIR;
    target = neighbors.negZ;
    tz = lz + CHUNK_SIZE;
  } else if (lz >= CHUNK_SIZE) {
    if (lx < 0 || lx >= CHUNK_SIZE) return BlockId.AIR;
    target = neighbors.posZ;
    tz = lz - CHUNK_SIZE;
  }
  if (!target) return BlockId.AIR;
  return target.blocks[(y * CHUNK_SIZE + tz) * CHUNK_SIZE + tx] as BlockId;
}

function aoLevel(s1: number, s2: number, diag: number): number {
  return s1 && s2 ? 0 : 3 - (s1 + s2 + diag);
}

function uploadPackedMesh(
  gl: WebGL2RenderingContext,
  existing: MeshBuffers | null,
  vertData: Uint8Array,
  vertCount: number,
  indexData: Uint32Array,
  indexCount: number,
): MeshBuffers | null {
  if (indexCount === 0) {
    if (existing) {
      gl.deleteVertexArray(existing.vao);
      gl.deleteBuffer(existing.vbo);
      gl.deleteBuffer(existing.ebo);
    }
    return null;
  }

  const buffers: MeshBuffers = existing ?? {
    vao: gl.createVertexArray()!,
    vbo: gl.createBuffer()!,
    ebo: gl.createBuffer()!,
    indexCount: 0,
    indexType: gl.UNSIGNED_SHORT,
  };

  gl.bindVertexArray(buffers.vao);

  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    vertData.subarray(0, vertCount * BYTES_PER_VERTEX),
    gl.STATIC_DRAW,
  );

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.ebo);
  if (vertCount <= 65535) {
    const shortIdx = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) shortIdx[i] = indexData[i];
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, shortIdx, gl.STATIC_DRAW);
    buffers.indexType = gl.UNSIGNED_SHORT;
  } else {
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexData.subarray(0, indexCount), gl.STATIC_DRAW);
    buffers.indexType = gl.UNSIGNED_INT;
  }

  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.UNSIGNED_BYTE, false, BYTES_PER_VERTEX, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, false, BYTES_PER_VERTEX, 4);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.UNSIGNED_BYTE, false, BYTES_PER_VERTEX, 8);

  gl.bindVertexArray(null);
  buffers.indexCount = indexCount;
  return buffers;
}

const SECTION_VOXEL_COUNT = CHUNK_SIZE * SECTION_HEIGHT * CHUNK_SIZE; // 4096

// Fast check if an entirely opaque solid section is surrounded by opaque solid blocks
function isSectionFullyOccluded(chunk: Chunk, neighbors: ChunkNeighbors, sy: number): boolean {
  if (chunk.sectionOpaque[sy] < SECTION_VOXEL_COUNT) return false;
  if (sy === 0 || chunk.sectionOpaque[sy - 1] < SECTION_VOXEL_COUNT) return false;
  if (sy + 1 >= chunk.numSections || chunk.sectionOpaque[sy + 1] < SECTION_VOXEL_COUNT) return false;
  if (!neighbors.posX || neighbors.posX.sectionOpaque[sy] < SECTION_VOXEL_COUNT) return false;
  if (!neighbors.negX || neighbors.negX.sectionOpaque[sy] < SECTION_VOXEL_COUNT) return false;
  if (!neighbors.posZ || neighbors.posZ.sectionOpaque[sy] < SECTION_VOXEL_COUNT) return false;
  if (!neighbors.negZ || neighbors.negZ.sectionOpaque[sy] < SECTION_VOXEL_COUNT) return false;
  return true;
}

export function buildChunkSectionMesh(
  gl: WebGL2RenderingContext,
  chunk: Chunk,
  sy: number,
  neighbors: ChunkNeighbors,
  scratch: MeshScratchBuffers,
  computeAO: boolean,
): void {
  const sec = chunk.sections[sy];

  // Fast skip for completely empty OR completely buried solid-stone 16x16x16 sections!
  if (chunk.sectionNonAir[sy] === 0 || isSectionFullyOccluded(chunk, neighbors, sy)) {
    sec.solidMesh = uploadPackedMesh(gl, sec.solidMesh, scratch.solidVerts, 0, scratch.solidIndices, 0);
    sec.waterMesh = uploadPackedMesh(gl, sec.waterMesh, scratch.waterVerts, 0, scratch.waterIndices, 0);
    sec.dirty = false;
    sec.stats = {
      solidVertices: 0,
      solidTriangles: 0,
      waterTriangles: 0,
      culledFaces: chunk.sectionOpaque[sy] === SECTION_VOXEL_COUNT ? SECTION_VOXEL_COUNT * 6 : 0,
    };
    return;
  }

  let solidVertCount = 0;
  let solidIdxCount = 0;
  let waterVertCount = 0;
  let waterIdxCount = 0;
  let culledFaces = 0;

  const yBase = sy * SECTION_HEIGHT;
  const mask = scratch.mask;

  const emitQuad = (
    isWater: boolean,
    faceId: number,
    tileIdx: number,
    emissive: number,
    ao0: number,
    ao1: number,
    ao2: number,
    ao3: number,
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    w: number,
    h: number,
  ) => {
    if (isWater) {
      scratch.ensureWaterVertexCapacity(waterVertCount + 4);
      scratch.ensureWaterIndexCapacity(waterIdxCount + 6);
      const vb = scratch.waterVerts;
      const ib = scratch.waterIndices;
      const vBase = waterVertCount;
      let o = vBase * BYTES_PER_VERTEX;

      vb[o] = x0; vb[o + 1] = y0; vb[o + 2] = z0; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao0; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = 0; vb[o + 9] = h; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x1; vb[o + 1] = y1; vb[o + 2] = z1; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao1; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = w; vb[o + 9] = h; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x2; vb[o + 1] = y2; vb[o + 2] = z2; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao2; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = w; vb[o + 9] = 0; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x3; vb[o + 1] = y3; vb[o + 2] = z3; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao3; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = 0; vb[o + 9] = 0; vb[o + 10] = 0; vb[o + 11] = 0;

      ib[waterIdxCount] = vBase;
      ib[waterIdxCount + 1] = vBase + 1;
      ib[waterIdxCount + 2] = vBase + 2;
      ib[waterIdxCount + 3] = vBase;
      ib[waterIdxCount + 4] = vBase + 2;
      ib[waterIdxCount + 5] = vBase + 3;
      waterVertCount += 4;
      waterIdxCount += 6;
    } else {
      scratch.ensureSolidVertexCapacity(solidVertCount + 4);
      scratch.ensureSolidIndexCapacity(solidIdxCount + 6);
      const vb = scratch.solidVerts;
      const ib = scratch.solidIndices;
      const vBase = solidVertCount;
      let o = vBase * BYTES_PER_VERTEX;

      vb[o] = x0; vb[o + 1] = y0; vb[o + 2] = z0; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao0; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = 0; vb[o + 9] = h; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x1; vb[o + 1] = y1; vb[o + 2] = z1; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao1; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = w; vb[o + 9] = h; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x2; vb[o + 1] = y2; vb[o + 2] = z2; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao2; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = w; vb[o + 9] = 0; vb[o + 10] = 0; vb[o + 11] = 0;
      o += BYTES_PER_VERTEX;

      vb[o] = x3; vb[o + 1] = y3; vb[o + 2] = z3; vb[o + 3] = faceId;
      vb[o + 4] = tileIdx; vb[o + 5] = ao3; vb[o + 6] = emissive; vb[o + 7] = 0;
      vb[o + 8] = 0; vb[o + 9] = 0; vb[o + 10] = 0; vb[o + 11] = 0;

      if (ao0 + ao2 > ao1 + ao3) {
        ib[solidIdxCount] = vBase;
        ib[solidIdxCount + 1] = vBase + 1;
        ib[solidIdxCount + 2] = vBase + 2;
        ib[solidIdxCount + 3] = vBase;
        ib[solidIdxCount + 4] = vBase + 2;
        ib[solidIdxCount + 5] = vBase + 3;
      } else {
        ib[solidIdxCount] = vBase + 1;
        ib[solidIdxCount + 1] = vBase + 2;
        ib[solidIdxCount + 2] = vBase + 3;
        ib[solidIdxCount + 3] = vBase + 1;
        ib[solidIdxCount + 4] = vBase + 3;
        ib[solidIdxCount + 5] = vBase;
      }
      solidVertCount += 4;
      solidIdxCount += 6;
    }
  };

  const packMask = (block: BlockId, ao0: number, ao1: number, ao2: number, ao3: number): number =>
    block | (ao0 << 6) | (ao1 << 8) | (ao2 << 10) | (ao3 << 12);

  const sweepGreedy = (
    uSize: number,
    vSize: number,
    onQuad: (u: number, v: number, w: number, h: number, key: number) => void,
  ) => {
    for (let v = 0; v < vSize; v++) {
      let u = 0;
      const rowOff = v * uSize;
      while (u < uSize) {
        const key = mask[rowOff + u];
        if (key === 0) {
          u++;
          continue;
        }
        let w = 1;
        while (u + w < uSize && mask[rowOff + u + w] === key) {
          w++;
        }
        let h = 1;
        outer: while (v + h < vSize) {
          const nextRow = (v + h) * uSize;
          for (let k = 0; k < w; k++) {
            if (mask[nextRow + u + k] !== key) break outer;
          }
          h++;
        }

        onQuad(u, v, w, h, key);

        for (let dv = 0; dv < h; dv++) {
          const clearRow = (v + dv) * uSize;
          for (let du = 0; du < w; du++) {
            mask[clearRow + u + du] = 0;
          }
        }
        u += w;
      }
    }
  };

  const shouldEmit = (block: BlockId, neighbor: BlockId): boolean => {
    if (block === BlockId.AIR) return false;
    if (block === BlockId.WATER) {
      if (neighbor === BlockId.WATER || (neighbor !== BlockId.AIR && !TRANSPARENT_TABLE[neighbor])) {
        culledFaces++;
        return false;
      }
      return true;
    }
    if (neighbor !== BlockId.AIR) {
      if (!TRANSPARENT_TABLE[neighbor]) {
        culledFaces++;
        return false;
      }
      if (neighbor === block && block === BlockId.GLASS) {
        culledFaces++;
        return false;
      }
    }
    return true;
  };

  // 1. +Y (0) & -Y (1) within section local Y (0..15)
  for (let pass = 0; pass < 2; pass++) {
    const isTop = pass === 0;
    const ny = isTop ? 1 : -1;
    const faceId = isTop ? 0 : 1;

    for (let ly = 0; ly < SECTION_HEIGHT; ly++) {
      const y = yBase + ly;
      const py = y + ny;
      let anyFace = false;

      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const block = chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
          const neighbor = getFastBlock(chunk, neighbors, lx, py, lz);
          if (!shouldEmit(block, neighbor)) {
            mask[lz * CHUNK_SIZE + lx] = 0;
            continue;
          }
          anyFace = true;
          if (!computeAO || block === BlockId.WATER || EMISSIVE_TABLE[block] > 0) {
            mask[lz * CHUNK_SIZE + lx] = packMask(block, 3, 3, 3, 3);
          } else {
            const xm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, py, lz)];
            const xp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, py, lz)];
            const zm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx, py, lz - 1)];
            const zp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx, py, lz + 1)];
            const mm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, py, lz - 1)];
            const pm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, py, lz - 1)];
            const mp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, py, lz + 1)];
            const pp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, py, lz + 1)];

            mask[lz * CHUNK_SIZE + lx] = isTop
              ? packMask(
                  block,
                  aoLevel(xm, zp, mp),
                  aoLevel(xp, zp, pp),
                  aoLevel(xp, zm, pm),
                  aoLevel(xm, zm, mm),
                )
              : packMask(
                  block,
                  aoLevel(xm, zm, mm),
                  aoLevel(xp, zm, pm),
                  aoLevel(xp, zp, pp),
                  aoLevel(xm, zp, mp),
                );
          }
        }
      }

      if (!anyFace) continue;

      sweepGreedy(CHUNK_SIZE, CHUNK_SIZE, (u, v, w, h, key) => {
        const block = (key & 63) as BlockId;
        const ao0 = (key >> 6) & 3;
        const ao1 = (key >> 8) & 3;
        const ao2 = (key >> 10) & 3;
        const ao3 = (key >> 12) & 3;
        const isWater = block === BlockId.WATER;
        const tileIdx = isTop ? TILE_TOP[block] : TILE_BOTTOM[block];
        const em = EMISSIVE_TABLE[block];

        if (isTop) {
          const yy = ly + 1;
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            u, yy, v + h,
            u + w, yy, v + h,
            u + w, yy, v,
            u, yy, v,
            w, h,
          );
        } else {
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            u, ly, v,
            u + w, ly, v,
            u + w, ly, v + h,
            u, ly, v + h,
            w, h,
          );
        }
      });
    }
  }

  // 2. +X (2) & -X (3)
  for (let pass = 0; pass < 2; pass++) {
    const isPos = pass === 0;
    const nx = isPos ? 1 : -1;
    const faceId = isPos ? 2 : 3;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const px = lx + nx;
      let anyFace = false;

      for (let ly = 0; ly < SECTION_HEIGHT; ly++) {
        const y = yBase + ly;
        const rowOff = ly * CHUNK_SIZE;
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
          const block = chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
          const neighbor = getFastBlock(chunk, neighbors, px, y, lz);
          if (!shouldEmit(block, neighbor)) {
            mask[rowOff + lz] = 0;
            continue;
          }
          anyFace = true;
          if (!computeAO || block === BlockId.WATER || EMISSIVE_TABLE[block] > 0) {
            mask[rowOff + lz] = packMask(block, 3, 3, 3, 3);
          } else {
            const ym = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y - 1, lz)];
            const yp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y + 1, lz)];
            const zm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y, lz - 1)];
            const zp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y, lz + 1)];
            const mm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y - 1, lz - 1)];
            const pm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y + 1, lz - 1)];
            const mp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y - 1, lz + 1)];
            const pp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, px, y + 1, lz + 1)];

            mask[rowOff + lz] = isPos
              ? packMask(
                  block,
                  aoLevel(ym, zp, mp),
                  aoLevel(ym, zm, mm),
                  aoLevel(yp, zm, pm),
                  aoLevel(yp, zp, pp),
                )
              : packMask(
                  block,
                  aoLevel(ym, zm, mm),
                  aoLevel(ym, zp, mp),
                  aoLevel(yp, zp, pp),
                  aoLevel(yp, zm, pm),
                );
          }
        }
      }

      if (!anyFace) continue;

      sweepGreedy(CHUNK_SIZE, SECTION_HEIGHT, (u, v, w, h, key) => {
        const block = (key & 63) as BlockId;
        const ao0 = (key >> 6) & 3;
        const ao1 = (key >> 8) & 3;
        const ao2 = (key >> 10) & 3;
        const ao3 = (key >> 12) & 3;
        const isWater = block === BlockId.WATER;
        const tileIdx = TILE_SIDE[block];
        const em = EMISSIVE_TABLE[block];

        if (isPos) {
          const xx = lx + 1;
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            xx, v, u + w,
            xx, v, u,
            xx, v + h, u,
            xx, v + h, u + w,
            w, h,
          );
        } else {
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            lx, v, u,
            lx, v, u + w,
            lx, v + h, u + w,
            lx, v + h, u,
            w, h,
          );
        }
      });
    }
  }

  // 3. +Z (4) & -Z (5)
  for (let pass = 0; pass < 2; pass++) {
    const isPos = pass === 0;
    const nz = isPos ? 1 : -1;
    const faceId = isPos ? 4 : 5;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const pz = lz + nz;
      let anyFace = false;

      for (let ly = 0; ly < SECTION_HEIGHT; ly++) {
        const y = yBase + ly;
        const rowOff = ly * CHUNK_SIZE;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const block = chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
          const neighbor = getFastBlock(chunk, neighbors, lx, y, pz);
          if (!shouldEmit(block, neighbor)) {
            mask[rowOff + lx] = 0;
            continue;
          }
          anyFace = true;
          if (!computeAO || block === BlockId.WATER || EMISSIVE_TABLE[block] > 0) {
            mask[rowOff + lx] = packMask(block, 3, 3, 3, 3);
          } else {
            const xm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, y, pz)];
            const xp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, y, pz)];
            const ym = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx, y - 1, pz)];
            const yp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx, y + 1, pz)];
            const mm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, y - 1, pz)];
            const pm = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, y - 1, pz)];
            const mp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx - 1, y + 1, pz)];
            const pp = OCCLUDING_TABLE[getFastBlock(chunk, neighbors, lx + 1, y + 1, pz)];

            mask[rowOff + lx] = isPos
              ? packMask(
                  block,
                  aoLevel(xm, ym, mm),
                  aoLevel(xp, ym, pm),
                  aoLevel(xp, yp, pp),
                  aoLevel(xm, yp, mp),
                )
              : packMask(
                  block,
                  aoLevel(xp, ym, pm),
                  aoLevel(xm, ym, mm),
                  aoLevel(xm, yp, mp),
                  aoLevel(xp, yp, pp),
                );
          }
        }
      }

      if (!anyFace) continue;

      sweepGreedy(CHUNK_SIZE, SECTION_HEIGHT, (u, v, w, h, key) => {
        const block = (key & 63) as BlockId;
        const ao0 = (key >> 6) & 3;
        const ao1 = (key >> 8) & 3;
        const ao2 = (key >> 10) & 3;
        const ao3 = (key >> 12) & 3;
        const isWater = block === BlockId.WATER;
        const tileIdx = TILE_SIDE[block];
        const em = EMISSIVE_TABLE[block];

        if (isPos) {
          const zz = lz + 1;
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            u, v, zz,
            u + w, v, zz,
            u + w, v + h, zz,
            u, v + h, zz,
            w, h,
          );
        } else {
          emitQuad(
            isWater, faceId, tileIdx, em, ao0, ao1, ao2, ao3,
            u + w, v, lz,
            u, v, lz,
            u, v + h, lz,
            u + w, v + h, lz,
            w, h,
          );
        }
      });
    }
  }

  sec.solidMesh = uploadPackedMesh(
    gl,
    sec.solidMesh,
    scratch.solidVerts,
    solidVertCount,
    scratch.solidIndices,
    solidIdxCount,
  );
  sec.waterMesh = uploadPackedMesh(
    gl,
    sec.waterMesh,
    scratch.waterVerts,
    waterVertCount,
    scratch.waterIndices,
    waterIdxCount,
  );
  sec.dirty = false;
  sec.stats = {
    solidVertices: solidVertCount,
    solidTriangles: solidIdxCount / 3,
    waterTriangles: waterIdxCount / 3,
    culledFaces,
  };
}
