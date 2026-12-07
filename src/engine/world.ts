import { BlockId } from './blocks';
import {
  CHUNK_SIZE,
  Chunk,
  ChunkNeighbors,
  MeshScratchBuffers,
  buildChunkSectionMesh,
} from './chunk';
import { NoiseGenerator, hash2D } from './math';

export type WorldStyle = 'biomes' | 'superflat' | 'mountains' | 'islands' | 'canyon';

export interface WorldGenConfig {
  seed: number;
  style: WorldStyle;
  groundDepth: number; // Base solid ground depth in blocks (4..200)
  topsoilDepth: number; // Subsoil layer thickness in blocks (0..12)
  hillAmplitude: number; // Vertical terrain relief amplitude (0..64)
  waterEnabled: boolean;
  seaLevelOffset: number; // Offset relative to groundDepth (-12..16)
  caveDensity: number; // 0..1
  treeDensity: number; // 0..1
  bedrockFloor: boolean;
  surfaceBlock: BlockId;
  subsoilBlock: BlockId;
  deepBlock: BlockId;
}

export interface WorldPreset {
  id: string;
  name: string;
  subtitle: string;
  config: Omit<WorldGenConfig, 'seed'>;
}

export const DEFAULT_WORLD_CONFIG: WorldGenConfig = {
  seed: 4219,
  style: 'biomes',
  groundDepth: 32,
  topsoilDepth: 3,
  hillAmplitude: 24,
  waterEnabled: true,
  seaLevelOffset: -2,
  caveDensity: 0.35,
  treeDensity: 0.45,
  bedrockFloor: true,
  surfaceBlock: BlockId.GRASS,
  subsoilBlock: BlockId.DIRT,
  deepBlock: BlockId.STONE,
};

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'biomes',
    name: 'Natural Biomes',
    subtitle: 'Rolling hills, alpine peaks, lakes, caves & forests',
    config: {
      style: 'biomes',
      groundDepth: 32,
      topsoilDepth: 3,
      hillAmplitude: 24,
      waterEnabled: true,
      seaLevelOffset: -2,
      caveDensity: 0.35,
      treeDensity: 0.45,
      bedrockFloor: true,
      surfaceBlock: BlockId.GRASS,
      subsoilBlock: BlockId.DIRT,
      deepBlock: BlockId.STONE,
    },
  },
  {
    id: 'deep_quarry',
    name: 'Deep Quarry (100m Stone)',
    subtitle: '100 blocks of solid stone strata beneath lush topsoil',
    config: {
      style: 'biomes',
      groundDepth: 100,
      topsoilDepth: 4,
      hillAmplitude: 10,
      waterEnabled: true,
      seaLevelOffset: -4,
      caveDensity: 0.25,
      treeDensity: 0.3,
      bedrockFloor: true,
      surfaceBlock: BlockId.GRASS,
      subsoilBlock: BlockId.DIRT,
      deepBlock: BlockId.STONE,
    },
  },
  {
    id: 'superflat',
    name: 'Superflat Builder',
    subtitle: 'Level build plane with customizable deep foundation',
    config: {
      style: 'superflat',
      groundDepth: 24,
      topsoilDepth: 3,
      hillAmplitude: 0,
      waterEnabled: false,
      seaLevelOffset: -6,
      caveDensity: 0,
      treeDensity: 0,
      bedrockFloor: true,
      surfaceBlock: BlockId.GRASS,
      subsoilBlock: BlockId.DIRT,
      deepBlock: BlockId.STONE,
    },
  },
  {
    id: 'mountains',
    name: 'Mountain Spires',
    subtitle: 'Dramatic ridge peaks, snow caps & deep stone roots',
    config: {
      style: 'mountains',
      groundDepth: 42,
      topsoilDepth: 3,
      hillAmplitude: 48,
      waterEnabled: true,
      seaLevelOffset: -6,
      caveDensity: 0.45,
      treeDensity: 0.35,
      bedrockFloor: true,
      surfaceBlock: BlockId.SNOW_GRASS,
      subsoilBlock: BlockId.COBBLESTONE,
      deepBlock: BlockId.STONE,
    },
  },
  {
    id: 'islands',
    name: 'Ocean Archipelago',
    subtitle: 'Sandy atolls, lagoons & submerged reefs',
    config: {
      style: 'islands',
      groundDepth: 24,
      topsoilDepth: 3,
      hillAmplitude: 18,
      waterEnabled: true,
      seaLevelOffset: 5,
      caveDensity: 0.2,
      treeDensity: 0.25,
      bedrockFloor: true,
      surfaceBlock: BlockId.GRASS,
      subsoilBlock: BlockId.SAND,
      deepBlock: BlockId.STONE,
    },
  },
];

export function computeWorldHeight(config: WorldGenConfig): number {
  const needed = config.groundDepth + config.hillAmplitude + 44;
  const aligned = Math.ceil(needed / 16) * 16;
  return Math.max(64, Math.min(320, aligned));
}

export function computeSeaLevel(config: WorldGenConfig, worldHeight: number): number {
  if (!config.waterEnabled) return -1;
  return Math.max(2, Math.min(worldHeight - 18, config.groundDepth + config.seaLevelOffset));
}

export class VoxelWorld {
  config: WorldGenConfig;
  seed: number;
  worldHeight: number;
  seaLevel: number;

  private noise: NoiseGenerator;
  private detailNoise: NoiseGenerator;
  private caveNoise: NoiseGenerator;
  readonly chunks = new Map<number, Chunk>();
  private readonly scratch = new MeshScratchBuffers();

  constructor(configOrSeed: WorldGenConfig | number = DEFAULT_WORLD_CONFIG) {
    const cfg: WorldGenConfig =
      typeof configOrSeed === 'number'
        ? { ...DEFAULT_WORLD_CONFIG, seed: configOrSeed }
        : { ...configOrSeed };
    this.config = cfg;
    this.seed = cfg.seed;
    this.worldHeight = computeWorldHeight(cfg);
    this.seaLevel = computeSeaLevel(cfg, this.worldHeight);
    this.noise = new NoiseGenerator(cfg.seed);
    this.detailNoise = new NoiseGenerator(cfg.seed + 101);
    this.caveNoise = new NoiseGenerator(cfg.seed + 997);
  }

  // Zero-allocation numeric chunk coordinate key
  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  reset(configOrSeed: WorldGenConfig | number, gl: WebGL2RenderingContext): void {
    for (const chunk of this.chunks.values()) {
      chunk.dispose(gl);
    }
    this.chunks.clear();

    const cfg: WorldGenConfig =
      typeof configOrSeed === 'number'
        ? { ...this.config, seed: configOrSeed }
        : { ...configOrSeed };
    this.config = cfg;
    this.seed = cfg.seed;
    this.worldHeight = computeWorldHeight(cfg);
    this.seaLevel = computeSeaLevel(cfg, this.worldHeight);
    this.noise = new NoiseGenerator(cfg.seed);
    this.detailNoise = new NoiseGenerator(cfg.seed + 101);
    this.caveNoise = new NoiseGenerator(cfg.seed + 997);
  }

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(this.key(cx, cz));
  }

  getOrGenerateChunk(cx: number, cz: number): Chunk {
    const k = this.key(cx, cz);
    const existing = this.chunks.get(k);
    if (existing) return existing;

    const chunk = new Chunk(cx, cz, this.worldHeight);
    this.generateChunkTerrain(chunk);
    this.chunks.set(k, chunk);

    this.markDirty(cx + 1, cz);
    this.markDirty(cx - 1, cz);
    this.markDirty(cx, cz + 1);
    this.markDirty(cx, cz - 1);

    return chunk;
  }

  getBlock = (wx: number, wy: number, wz: number): BlockId => {
    if (wy < 0 || wy >= this.worldHeight) return BlockId.AIR;
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk) return BlockId.AIR;
    const lx = ((ix % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((iz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    return chunk.getLocal(lx, Math.floor(wy), lz);
  };

  setBlock(wx: number, wy: number, wz: number, id: BlockId): boolean {
    const iy = Math.floor(wy);
    const minEditableY = this.config.bedrockFloor ? 1 : 0;
    if (iy < minEditableY || iy >= this.worldHeight) return false;
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk) return false;

    const lx = ((ix % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((iz % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    chunk.setLocal(lx, iy, lz, id);

    const sy = iy >> 4;
    if (lx === 0) this.markSectionDirty(cx - 1, cz, sy);
    if (lx === CHUNK_SIZE - 1) this.markSectionDirty(cx + 1, cz, sy);
    if (lz === 0) this.markSectionDirty(cx, cz - 1, sy);
    if (lz === CHUNK_SIZE - 1) this.markSectionDirty(cx, cz + 1, sy);
    return true;
  }

  private markDirty(cx: number, cz: number): void {
    const c = this.chunks.get(this.key(cx, cz));
    if (c) c.dirty = true;
  }

  private markSectionDirty(cx: number, cz: number, sy: number): void {
    const c = this.chunks.get(this.key(cx, cz));
    if (c) c.markSectionDirty(sy);
  }

  markAllDirty(): void {
    for (const chunk of this.chunks.values()) {
      chunk.dirty = true;
    }
  }

  getSurfaceHeight(wx: number, wz: number): number {
    const { groundDepth, hillAmplitude, style } = this.config;
    if (style === 'superflat' || hillAmplitude <= 0) {
      return Math.max(2, Math.min(this.worldHeight - 16, groundDepth));
    }

    const continental = this.noise.fbm2D(wx * 0.0065, wz * 0.0065, 4);
    const ridge = Math.abs(this.detailNoise.fbm2D(wx * 0.015, wz * 0.015, 3));
    const hills = this.detailNoise.fbm2D(wx * 0.032, wz * 0.032, 2);

    let h = groundDepth;
    if (style === 'mountains') {
      const spire = Math.pow(Math.max(0, 1.0 - ridge * 1.4), 1.6);
      h += continental * hillAmplitude * 0.6 + spire * hillAmplitude * 0.85 + hills * 6;
    } else if (style === 'islands') {
      const atoll = this.noise.fbm2D(wx * 0.012, wz * 0.012, 3);
      h += atoll * hillAmplitude * 0.85 + hills * (hillAmplitude * 0.2);
    } else if (style === 'canyon') {
      const plateau = Math.tanh(continental * 3.2);
      const terrace = Math.round((plateau + hills * 0.25) * 4) / 4;
      h += terrace * hillAmplitude * 0.75;
    } else {
      // Natural biomes
      h += continental * (hillAmplitude * 0.65) + hills * (hillAmplitude * 0.24);
      if (continental > 0.14) {
        h += (continental - 0.14) * (hillAmplitude * 1.45) * (0.4 + ridge);
      }
    }

    return Math.max(2, Math.min(this.worldHeight - 16, Math.floor(h)));
  }

  private generateChunkTerrain(chunk: Chunk): void {
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseZ = chunk.cz * CHUNK_SIZE;
    const heights = new Int32Array(CHUNK_SIZE * CHUNK_SIZE);

    const {
      style,
      groundDepth,
      topsoilDepth,
      hillAmplitude,
      caveDensity,
      treeDensity,
      bedrockFloor,
      surfaceBlock,
      subsoilBlock,
      deepBlock,
    } = this.config;
    const sea = this.seaLevel;
    const alpineStart = groundDepth + Math.max(14, Math.floor(hillAmplitude * 0.65));
    const snowStart = alpineStart + 5;
    // Cave threshold: caveDensity 0 -> disabled; 1 -> ~0.12 (lots of caves); 0.35 -> ~0.36
    const caveThreshold = caveDensity <= 0.01 ? 2.0 : 0.56 - caveDensity * 0.42;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = baseZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = baseX + lx;
        const surfH = this.getSurfaceHeight(wx, wz);
        heights[lz * CHUNK_SIZE + lx] = surfH;

        const isBeach = sea > 0 && surfH <= sea + 2 && style !== 'superflat';
        const isAlpine = style !== 'superflat' && surfH >= alpineStart;
        const maxColY = Math.max(surfH, sea);
        const subsoilMinY = Math.max(bedrockFloor ? 1 : 0, surfH - topsoilDepth);

        for (let y = 0; y <= maxColY; y++) {
          if (y === 0 && bedrockFloor) {
            chunk.setLocal(lx, y, lz, BlockId.BEDROCK);
            continue;
          }

          if (y <= surfH) {
            // Optional underground cave carving
            if (caveThreshold < 1.5 && y > (bedrockFloor ? 3 : 2) && y < surfH - Math.max(2, topsoilDepth)) {
              const cave = this.caveNoise.noise3D(wx * 0.065, y * 0.08, wz * 0.065);
              if (cave > caveThreshold) {
                continue;
              }
            }

            if (y === surfH) {
              if (isBeach) {
                chunk.setLocal(lx, y, lz, BlockId.SAND);
              } else if (isAlpine && style === 'biomes') {
                chunk.setLocal(lx, y, lz, surfH >= snowStart ? BlockId.SNOW_GRASS : BlockId.STONE);
              } else if (style === 'mountains' && surfH >= snowStart) {
                chunk.setLocal(lx, y, lz, BlockId.SNOW_GRASS);
              } else {
                chunk.setLocal(lx, y, lz, surfaceBlock);
              }
            } else if (y >= subsoilMinY && topsoilDepth > 0) {
              if (isBeach) {
                chunk.setLocal(lx, y, lz, BlockId.SAND);
              } else if (isAlpine && style === 'biomes') {
                chunk.setLocal(lx, y, lz, BlockId.STONE);
              } else {
                chunk.setLocal(lx, y, lz, subsoilBlock);
              }
            } else {
              chunk.setLocal(lx, y, lz, deepBlock);
            }
          } else if (sea > 0 && y <= sea) {
            chunk.setLocal(lx, y, lz, BlockId.WATER);
          }
        }
      }
    }

    // Plant trees strictly inside chunk bounds when treeDensity > 0
    if (treeDensity > 0.01 && style !== 'superflat') {
      const baseChance = treeDensity * 0.042;
      for (let lz = 2; lz < CHUNK_SIZE - 2; lz++) {
        const wz = baseZ + lz;
        for (let lx = 2; lx < CHUNK_SIZE - 2; lx++) {
          const wx = baseX + lx;
          const surfH = heights[lz * CHUNK_SIZE + lx];
          if (sea > 0 && surfH <= sea + 2) continue;
          if (surfH >= alpineStart - 2) continue;
          const surfBlock = chunk.getLocal(lx, surfH, lz);
          if (surfBlock !== BlockId.GRASS && surfBlock !== BlockId.SNOW_GRASS) continue;

          const treeRoll = hash2D(wx, wz, this.seed + 313);
          const forestNoise = this.detailNoise.noise2D(wx * 0.02, wz * 0.02);
          const multiplier = forestNoise > 0.05 ? 1.35 : 0.45;
          const threshold = 1.0 - baseChance * multiplier;

          if (treeRoll > threshold) {
            const trunkH = 4 + Math.floor(hash2D(wx, wz, this.seed + 719) * 3);
            for (let ty = 1; ty <= trunkH; ty++) {
              if (surfH + ty < this.worldHeight - 1) {
                chunk.setLocal(lx, surfH + ty, lz, BlockId.OAK_LOG);
              }
            }

            const crownBase = surfH + trunkH - 1;
            for (let dy = 0; dy <= 3; dy++) {
              const radius = dy === 3 ? 1 : 2;
              for (let dz = -radius; dz <= radius; dz++) {
                for (let dx = -radius; dx <= radius; dx++) {
                  if (dx === 0 && dz === 0 && dy < 2) continue;
                  if (Math.abs(dx) === radius && Math.abs(dz) === radius && (dy === 0 || dy >= 2)) {
                    if (dy === 3 || hash2D(wx + dx, wz + dz, dy + 17) > 0.45) continue;
                  }
                  const tx = lx + dx;
                  const tz = lz + dz;
                  const ty = crownBase + dy;
                  if (
                    tx >= 0 &&
                    tx < CHUNK_SIZE &&
                    tz >= 0 &&
                    tz < CHUNK_SIZE &&
                    ty < this.worldHeight
                  ) {
                    if (chunk.getLocal(tx, ty, tz) === BlockId.AIR) {
                      chunk.setLocal(tx, ty, tz, BlockId.OAK_LEAVES);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  private getNeighbors(cx: number, cz: number): ChunkNeighbors {
    return {
      posX: this.chunks.get(this.key(cx + 1, cz)),
      negX: this.chunks.get(this.key(cx - 1, cz)),
      posZ: this.chunks.get(this.key(cx, cz + 1)),
      negZ: this.chunks.get(this.key(cx, cz - 1)),
    };
  }

  updateChunksAround(
    gl: WebGL2RenderingContext,
    playerX: number,
    playerZ: number,
    renderDistance: number,
    computeAO: boolean,
    budgetMs = 4.5,
    maxGeneratePerFrame = 4,
  ): { activeChunks: Chunk[]; totalTriangles: number; totalCulledFaces: number } {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);
    const rSq = renderDistance * renderDistance + 1;

    const activeChunks: Chunk[] = [];
    const coords: { cx: number; cz: number; distSq: number }[] = [];

    for (let dz = -renderDistance; dz <= renderDistance; dz++) {
      for (let dx = -renderDistance; dx <= renderDistance; dx++) {
        const distSq = dx * dx + dz * dz;
        if (distSq <= rSq) {
          coords.push({ cx: pcx + dx, cz: pcz + dz, distSq });
        }
      }
    }
    coords.sort((a, b) => a.distSq - b.distSq);

    let generated = 0;
    for (const { cx, cz } of coords) {
      const k = this.key(cx, cz);
      let chunk = this.chunks.get(k);
      if (!chunk && generated < maxGeneratePerFrame) {
        chunk = this.getOrGenerateChunk(cx, cz);
        generated++;
      }
      if (chunk) {
        activeChunks.push(chunk);
      }
    }

    // Evict distant chunks cleanly to cap RAM & VRAM usage
    const unloadDistSq = (renderDistance + 2) * (renderDistance + 2);
    for (const [k, chunk] of this.chunks.entries()) {
      const dx = chunk.cx - pcx;
      const dz = chunk.cz - pcz;
      if (dx * dx + dz * dz > unloadDistSq) {
        chunk.dispose(gl);
        this.chunks.delete(k);
      }
    }

    // Time-budgeted per-section greedy meshing (top-down so surface geometry appears immediately)
    const startTime = performance.now();
    outerMesh: for (const chunk of activeChunks) {
      if (!chunk.dirty) continue;
      const neighbors = this.getNeighbors(chunk.cx, chunk.cz);
      for (let sy = chunk.numSections - 1; sy >= 0; sy--) {
        if (!chunk.sections[sy].dirty) continue;
        buildChunkSectionMesh(gl, chunk, sy, neighbors, this.scratch, computeAO);
        if (performance.now() - startTime >= budgetMs) {
          break outerMesh;
        }
      }
    }

    let totalTriangles = 0;
    let totalCulledFaces = 0;
    for (const chunk of activeChunks) {
      const stats = chunk.getTotalStats();
      totalTriangles += stats.solidTriangles + stats.waterTriangles;
      totalCulledFaces += stats.culledFaces;
    }

    return { activeChunks, totalTriangles, totalCulledFaces };
  }
}
