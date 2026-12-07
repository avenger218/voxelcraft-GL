import { BLOCK_DEFS, BlockId, DEFAULT_HOTBAR_SLOTS } from './blocks';
import { CHUNK_SIZE, ChunkSectionRender, SECTION_HEIGHT } from './chunk';
import { createMat4, lookAtMat4, multiplyMat4, perspectiveMat4 } from './math';
import { PrefabBlock } from './prefabs';
import { RaycastHit, raycastVoxel } from './raycast';
import {
  LINE_FRAGMENT_SHADER,
  LINE_VERTEX_SHADER,
  PARTICLE_FRAGMENT_SHADER,
  PARTICLE_VERTEX_SHADER,
  SKY_FRAGMENT_SHADER,
  SKY_VERTEX_SHADER,
  TERRAIN_FRAGMENT_SHADER,
  TERRAIN_VERTEX_SHADER,
  WATER_FRAGMENT_SHADER,
  WATER_VERTEX_SHADER,
  compileShaderProgram,
} from './shaders';
import {
  buildTextureAtlasCanvas,
  generateHotbarIcons,
  generateTileDataUrls,
  uploadAtlasTexture,
} from './textures';
import { DEFAULT_WORLD_CONFIG, VoxelWorld, WorldGenConfig } from './world';

export type QualityPreset = 'eco' | 'balanced' | 'high';
export type GameMode = 'survival' | 'creative';
export type BrushSize = 1 | 3 | 5;

export interface QualityConfig {
  label: string;
  dprCap: number;
  defaultRenderDistance: number;
  meshBudgetMs: number;
  maxGeneratePerFrame: number;
  computeAO: boolean;
  animateWater: boolean;
  maxParticles: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityConfig> = {
  eco: {
    label: 'Eco (Low-Spec)',
    dprCap: 1.0,
    defaultRenderDistance: 3,
    meshBudgetMs: 2.0,
    maxGeneratePerFrame: 2,
    computeAO: false,
    animateWater: false,
    maxParticles: 120,
  },
  balanced: {
    label: 'Balanced',
    dprCap: 1.25,
    defaultRenderDistance: 4,
    meshBudgetMs: 4.0,
    maxGeneratePerFrame: 4,
    computeAO: true,
    animateWater: true,
    maxParticles: 280,
  },
  high: {
    label: 'High',
    dprCap: 2.0,
    defaultRenderDistance: 6,
    meshBudgetMs: 7.0,
    maxGeneratePerFrame: 6,
    computeAO: true,
    animateWater: true,
    maxParticles: 600,
  },
};

export function detectRecommendedPreset(): QualityPreset {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const mem =
    typeof navigator !== 'undefined'
      ? (navigator as { deviceMemory?: number }).deviceMemory || 4
      : 4;
  if (cores <= 2 || mem <= 2) return 'eco';
  if (cores <= 4 || mem <= 4) return 'balanced';
  return 'balanced';
}

export interface EngineTelemetry {
  fps: number;
  x: number;
  y: number;
  z: number;
  chunkX: number;
  chunkZ: number;
  yawDeg: number;
  pitchDeg: number;
  drawCalls: number;
  culledChunks: number;
  triangles: number;
  culledFaces: number;
  loadedChunks: number;
  worldHeight: number;
  groundDepth: number;
  brushSize: BrushSize;
  gameMode: GameMode;
  flyMode: boolean;
  onGround: boolean;
  inWater: boolean;
  headInWater: boolean;
  health: number;
  maxHealth: number;
  oxygen: number;
  damageFlash: number;
  breakProgress: number;
  pointerLocked: boolean;
  targetBlock: string | null;
  timeOfDayLabel: string;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  life: number;
}

export interface EngineOptions {
  initialPreset: QualityPreset;
  initialMode?: GameMode;
  initialWorldConfig?: WorldGenConfig;
  onTelemetry: (data: EngineTelemetry) => void;
  onHotbarSelect: (index: number) => void;
  onBrushChange?: (size: BrushSize) => void;
  onInventoryChange: (inv: Record<number, number>, hotbarSlots: BlockId[]) => void;
  onPauseRequest: () => void;
  onContextLost: (lost: boolean) => void;
}

const PLAYER_RADIUS = 0.28;
const PLAYER_HEIGHT = 1.75;
const EYE_HEIGHT = 1.54;
const GRAVITY = 26.0;
const JUMP_SPEED = 8.8;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function createStarterInventory(): Record<number, number> {
  return {
    [BlockId.GRASS]: 8,
    [BlockId.DIRT]: 16,
    [BlockId.COBBLESTONE]: 24,
    [BlockId.OAK_LOG]: 8,
    [BlockId.OAK_PLANKS]: 24,
    [BlockId.OAK_LEAVES]: 8,
    [BlockId.BRICK]: 12,
    [BlockId.GLASS]: 12,
    [BlockId.GLOWSTONE]: 6,
    [BlockId.SAND]: 12,
    [BlockId.STONE]: 8,
    [BlockId.SNOW_GRASS]: 4,
  };
}

export class VoxelEngine {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  readonly world: VoxelWorld;
  readonly hotbarIcons: Record<number, string>;
  readonly tileDataUrls: Record<number, string>;
  readonly atlasDataUrl: string;

  private terrainProg: WebGLProgram;
  private waterProg: WebGLProgram;
  private skyProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private particleProg: WebGLProgram;

  private uTerrain: {
    viewProj: WebGLUniformLocation | null;
    cameraPos: WebGLUniformLocation | null;
    chunkOrigin: WebGLUniformLocation | null;
    atlas: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    sunColor: WebGLUniformLocation | null;
    ambientColor: WebGLUniformLocation | null;
    fogColor: WebGLUniformLocation | null;
    fogStart: WebGLUniformLocation | null;
    fogEnd: WebGLUniformLocation | null;
    useAO: WebGLUniformLocation | null;
  };
  private uWater: {
    viewProj: WebGLUniformLocation | null;
    cameraPos: WebGLUniformLocation | null;
    chunkOrigin: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    animateWater: WebGLUniformLocation | null;
    atlas: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    sunColor: WebGLUniformLocation | null;
    ambientColor: WebGLUniformLocation | null;
    fogColor: WebGLUniformLocation | null;
    fogStart: WebGLUniformLocation | null;
    fogEnd: WebGLUniformLocation | null;
  };
  private uSky: {
    cameraForward: WebGLUniformLocation | null;
    cameraRight: WebGLUniformLocation | null;
    cameraUp: WebGLUniformLocation | null;
    tanHalfFov: WebGLUniformLocation | null;
    aspect: WebGLUniformLocation | null;
    sunDir: WebGLUniformLocation | null;
    zenithColor: WebGLUniformLocation | null;
    horizonColor: WebGLUniformLocation | null;
    sunDiskColor: WebGLUniformLocation | null;
  };
  private uLine: {
    viewProj: WebGLUniformLocation | null;
    offset: WebGLUniformLocation | null;
    scale: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
  };
  private uParticle: {
    viewProj: WebGLUniformLocation | null;
  };

  private atlasTexture: WebGLTexture;
  private skyVao: WebGLVertexArrayObject;
  private boxVao: WebGLVertexArrayObject;
  private particleVao: WebGLVertexArrayObject;
  private particleVbo: WebGLBuffer;

  private projMat = createMat4();
  private viewMat = createMat4();
  private viewProjMat = createMat4();
  private frustumPlanes = new Float32Array(24);

  // Player & Gameplay Mode state
  pos = { x: 8.5, y: 46, z: 8.5 };
  vel = { x: 0, y: 0, z: 0 };
  yaw = -0.65;
  pitch = -0.18;
  gameMode: GameMode;
  flyMode = false;
  onGround = false;
  inWater = false;
  headInWater = false;
  isActive = false;

  // Survival vitals & inventory
  health = 20;
  readonly maxHealth = 20;
  oxygen = 10;
  damageFlash = 0;
  private fallStartY: number | null = null;
  private drownTick = 0;
  private regenTick = 0;
  hotbarSlots: BlockId[] = [...DEFAULT_HOTBAR_SLOTS];
  inventory: Record<number, number> = createStarterInventory();

  // Mining state
  private miningHeld = false;
  private miningTargetKey = '';
  private breakProgress = 0;
  private mineParticleTimer = 0;

  // Quality & World Settings
  qualityPreset: QualityPreset;
  quality: QualityConfig;
  renderDistance: number;
  brushSize: BrushSize = 1;
  timeOfDay = 0.28;
  autoCycleTime = true;
  selectedHotbarIdx = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private dragging = false;
  private dragMoved = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private currentFov = 70;
  private walkBobPhase = 0;

  // Runtime stats & particles
  private particles: Particle[] = [];
  private particleFloatBuf = new Float32Array(600 * 6);
  private currentHit: RaycastHit | null = null;
  private rafId = 0;
  private lastFrameTime = performance.now();
  private elapsedTime = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private telemetryTimer = 0;
  private disposed = false;

  private options: EngineOptions;

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
    this.canvas = canvas;
    this.options = options;
    this.qualityPreset = options.initialPreset;
    this.quality = QUALITY_PRESETS[this.qualityPreset];
    this.renderDistance = this.quality.defaultRenderDistance;
    this.gameMode = options.initialMode ?? 'survival';
    this.flyMode = this.gameMode === 'creative';

    const gl = canvas.getContext('webgl2', {
      antialias: this.qualityPreset === 'high',
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser.');
    }
    this.gl = gl;

    this.terrainProg = compileShaderProgram(gl, TERRAIN_VERTEX_SHADER, TERRAIN_FRAGMENT_SHADER);
    this.waterProg = compileShaderProgram(gl, WATER_VERTEX_SHADER, WATER_FRAGMENT_SHADER);
    this.skyProg = compileShaderProgram(gl, SKY_VERTEX_SHADER, SKY_FRAGMENT_SHADER);
    this.lineProg = compileShaderProgram(gl, LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER);
    this.particleProg = compileShaderProgram(gl, PARTICLE_VERTEX_SHADER, PARTICLE_FRAGMENT_SHADER);

    this.uTerrain = {
      viewProj: gl.getUniformLocation(this.terrainProg, 'uViewProj'),
      cameraPos: gl.getUniformLocation(this.terrainProg, 'uCameraPos'),
      chunkOrigin: gl.getUniformLocation(this.terrainProg, 'uChunkOrigin'),
      atlas: gl.getUniformLocation(this.terrainProg, 'uAtlas'),
      sunDir: gl.getUniformLocation(this.terrainProg, 'uSunDir'),
      sunColor: gl.getUniformLocation(this.terrainProg, 'uSunColor'),
      ambientColor: gl.getUniformLocation(this.terrainProg, 'uAmbientColor'),
      fogColor: gl.getUniformLocation(this.terrainProg, 'uFogColor'),
      fogStart: gl.getUniformLocation(this.terrainProg, 'uFogStart'),
      fogEnd: gl.getUniformLocation(this.terrainProg, 'uFogEnd'),
      useAO: gl.getUniformLocation(this.terrainProg, 'uUseAO'),
    };
    this.uWater = {
      viewProj: gl.getUniformLocation(this.waterProg, 'uViewProj'),
      cameraPos: gl.getUniformLocation(this.waterProg, 'uCameraPos'),
      chunkOrigin: gl.getUniformLocation(this.waterProg, 'uChunkOrigin'),
      time: gl.getUniformLocation(this.waterProg, 'uTime'),
      animateWater: gl.getUniformLocation(this.waterProg, 'uAnimateWater'),
      atlas: gl.getUniformLocation(this.waterProg, 'uAtlas'),
      sunDir: gl.getUniformLocation(this.waterProg, 'uSunDir'),
      sunColor: gl.getUniformLocation(this.waterProg, 'uSunColor'),
      ambientColor: gl.getUniformLocation(this.waterProg, 'uAmbientColor'),
      fogColor: gl.getUniformLocation(this.waterProg, 'uFogColor'),
      fogStart: gl.getUniformLocation(this.waterProg, 'uFogStart'),
      fogEnd: gl.getUniformLocation(this.waterProg, 'uFogEnd'),
    };
    this.uSky = {
      cameraForward: gl.getUniformLocation(this.skyProg, 'uCameraForward'),
      cameraRight: gl.getUniformLocation(this.skyProg, 'uCameraRight'),
      cameraUp: gl.getUniformLocation(this.skyProg, 'uCameraUp'),
      tanHalfFov: gl.getUniformLocation(this.skyProg, 'uTanHalfFov'),
      aspect: gl.getUniformLocation(this.skyProg, 'uAspect'),
      sunDir: gl.getUniformLocation(this.skyProg, 'uSunDir'),
      zenithColor: gl.getUniformLocation(this.skyProg, 'uZenithColor'),
      horizonColor: gl.getUniformLocation(this.skyProg, 'uHorizonColor'),
      sunDiskColor: gl.getUniformLocation(this.skyProg, 'uSunDiskColor'),
    };
    this.uLine = {
      viewProj: gl.getUniformLocation(this.lineProg, 'uViewProj'),
      offset: gl.getUniformLocation(this.lineProg, 'uOffset'),
      scale: gl.getUniformLocation(this.lineProg, 'uScale'),
      color: gl.getUniformLocation(this.lineProg, 'uColor'),
    };
    this.uParticle = {
      viewProj: gl.getUniformLocation(this.particleProg, 'uViewProj'),
    };

    const atlasCanvas = buildTextureAtlasCanvas();
    this.atlasTexture = uploadAtlasTexture(gl, atlasCanvas);
    this.hotbarIcons = generateHotbarIcons(atlasCanvas);
    this.tileDataUrls = generateTileDataUrls(atlasCanvas);
    this.atlasDataUrl = atlasCanvas.toDataURL();

    this.skyVao = gl.createVertexArray()!;
    const skyVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.boxVao = gl.createVertexArray()!;
    const boxVbo = gl.createBuffer()!;
    const boxVerts = new Float32Array([
      0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0,
      0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0,
      0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 1, 1,
    ]);
    gl.bindVertexArray(this.boxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, boxVbo);
    gl.bufferData(gl.ARRAY_BUFFER, boxVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.particleVao = gl.createVertexArray()!;
    this.particleVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.particleFloatBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);

    this.world = new VoxelWorld(options.initialWorldConfig ?? DEFAULT_WORLD_CONFIG);
    this.spawnPlayerSafely();
    this.world.updateChunksAround(
      gl,
      this.pos.x,
      this.pos.z,
      Math.min(3, this.renderDistance),
      this.quality.computeAO,
      80,
      49,
    );

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    this.attachEvents();
    this.handleResize();
    this.emitInventory();
    this.startLoop();
  }

  private emitInventory(): void {
    this.options.onInventoryChange({ ...this.inventory }, [...this.hotbarSlots]);
  }

  setGameMode(mode: GameMode): void {
    this.gameMode = mode;
    if (mode === 'survival') {
      this.flyMode = false;
      this.health = this.maxHealth;
      this.oxygen = 10;
      this.fallStartY = null;
    } else {
      this.health = this.maxHealth;
      this.oxygen = 10;
      this.damageFlash = 0;
    }
    this.breakProgress = 0;
    this.miningHeld = false;
  }

  assignHotbarBlock(blockId: BlockId, slotIdx = this.selectedHotbarIdx): void {
    const idx = Math.max(0, Math.min(this.hotbarSlots.length - 1, slotIdx));
    this.hotbarSlots[idx] = blockId;
    this.selectedHotbarIdx = idx;
    this.options.onHotbarSelect(idx);
    this.emitInventory();
  }

  // Stamp an asset library prefab directly in front of the player
  spawnPrefab(blocks: PrefabBlock[]): boolean {
    const fwdX = Math.cos(this.yaw);
    const fwdZ = Math.sin(this.yaw);
    const baseX = Math.floor(this.pos.x + fwdX * 5);
    const baseZ = Math.floor(this.pos.z + fwdZ * 5);

    // Find ground surface at anchor
    let baseY = Math.floor(this.pos.y);
    for (let y = this.world.worldHeight - 4; y >= 1; y--) {
      const b = this.world.getBlock(baseX, y, baseZ);
      if (b !== BlockId.AIR && b !== BlockId.WATER) {
        baseY = y + 1;
        break;
      }
    }

    let placedAny = false;
    for (const pb of blocks) {
      const wx = baseX + pb.dx;
      const wy = baseY + pb.dy;
      const wz = baseZ + pb.dz;
      const cx = Math.floor(wx / CHUNK_SIZE);
      const cz = Math.floor(wz / CHUNK_SIZE);
      this.world.getOrGenerateChunk(cx, cz);
      if (this.world.setBlock(wx, wy, wz, pb.block)) {
        placedAny = true;
      }
    }
    return placedAny;
  }

  setQualityPreset(preset: QualityPreset): void {
    const prevAO = this.quality.computeAO;
    this.qualityPreset = preset;
    this.quality = QUALITY_PRESETS[preset];
    this.renderDistance = this.quality.defaultRenderDistance;
    if (prevAO !== this.quality.computeAO) {
      this.world.markAllDirty();
    }
    this.handleResize();
  }

  private spawnPlayerSafely(): void {
    const sx = 8.5;
    const sz = 8.5;
    this.world.getOrGenerateChunk(0, 0);
    const minWaterClear = this.world.seaLevel > 0 ? this.world.seaLevel + 2 : 2;
    let topY = Math.max(
      minWaterClear,
      this.world.getSurfaceHeight(Math.floor(sx), Math.floor(sz)) + 2,
    );
    for (let y = this.world.worldHeight - 2; y >= 1; y--) {
      const b = this.world.getBlock(Math.floor(sx), y, Math.floor(sz));
      if (b !== BlockId.AIR && b !== BlockId.WATER) {
        topY = Math.max(minWaterClear, y + 2);
        break;
      }
    }
    this.pos = { x: sx, y: topY, z: sz };
    this.vel = { x: 0, y: 0, z: 0 };
    this.fallStartY = null;
  }

  setBrushSize(size: BrushSize): void {
    this.brushSize = size;
    this.options.onBrushChange?.(size);
  }

  applyWorldConfig(config: WorldGenConfig): void {
    this.regenerateWorld(config);
  }

  regenerateWorld(configOrSeed: number | WorldGenConfig): void {
    this.particles = [];
    this.world.reset(configOrSeed, this.gl);
    this.spawnPlayerSafely();
    this.health = this.maxHealth;
    this.oxygen = 10;
    this.world.updateChunksAround(
      this.gl,
      this.pos.x,
      this.pos.z,
      Math.min(3, this.renderDistance),
      this.quality.computeAO,
      80,
      49,
    );
  }

  setTimePreset(preset: 'dawn' | 'noon' | 'sunset' | 'night'): void {
    const map = { dawn: 0.04, noon: 0.25, sunset: 0.51, night: 0.78 };
    this.timeOfDay = map[preset];
  }

  requestGameplayFocus(): void {
    this.isActive = true;
    try {
      const res = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {
      // Fallback drag-look stays active
    }
  }

  releaseGameplayFocus(): void {
    this.isActive = false;
    this.miningHeld = false;
    this.breakProgress = 0;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
  }

  private attachEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    for (const chunk of this.world.chunks.values()) {
      chunk.dispose(this.gl);
    }
  }

  private handleVisibilityChange = (): void => {
    if (!document.hidden) {
      this.lastFrameTime = performance.now();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.options.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.options.onContextLost(false);
    const atlasCanvas = buildTextureAtlasCanvas();
    this.atlasTexture = uploadAtlasTexture(this.gl, atlasCanvas);
    this.world.markAllDirty();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.dprCap);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  };

  private handlePointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (this.pointerLocked) {
      this.isActive = true;
    } else if (wasLocked && this.isActive) {
      this.isActive = false;
      this.miningHeld = false;
      this.breakProgress = 0;
      this.keys.clear();
      this.options.onPauseRequest();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.isActive) return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }

    this.keys.add(e.code);

    if (e.code === 'KeyF') {
      if (this.gameMode === 'creative') {
        this.flyMode = !this.flyMode;
        this.vel.y = 0;
      }
    } else if (e.code === 'KeyB') {
      if (this.gameMode === 'creative') {
        const next: BrushSize = this.brushSize === 1 ? 3 : this.brushSize === 3 ? 5 : 1;
        this.setBrushSize(next);
      }
    } else if (e.code === 'KeyQ') {
      if (this.gameMode === 'creative') {
        this.breakTargetBlockInstant();
      } else {
        this.miningHeld = true;
      }
    } else if (e.code === 'KeyE') {
      this.placeTargetBlock();
    } else if (e.code === 'KeyT') {
      this.timeOfDay = (this.timeOfDay + 0.25) % 1.0;
    } else if (e.code === 'Tab') {
      e.preventDefault();
      this.releaseGameplayFocus();
      this.options.onPauseRequest();
    } else if (e.code.startsWith('Digit')) {
      const n = parseInt(e.code.replace('Digit', ''), 10);
      if (n >= 1 && n <= 9 && n - 1 < this.hotbarSlots.length) {
        this.selectedHotbarIdx = n - 1;
        this.options.onHotbarSelect(this.selectedHotbarIdx);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyQ') {
      this.miningHeld = false;
      this.breakProgress = 0;
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.isActive) return;

    if (this.pointerLocked) {
      if (e.button === 0) {
        if (this.gameMode === 'creative') {
          this.breakTargetBlockInstant();
        } else {
          this.miningHeld = true;
        }
      } else if (e.button === 2) {
        this.placeTargetBlock();
      }
      return;
    }

    if (e.button === 0) {
      this.dragging = true;
      this.dragMoved = false;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (this.gameMode === 'survival') {
        this.miningHeld = true;
      }
    } else if (e.button === 2) {
      this.placeTargetBlock();
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.isActive) return;
    const sensitivity = 0.0023;

    if (this.pointerLocked) {
      this.yaw += e.movementX * sensitivity;
      this.pitch -= e.movementY * sensitivity;
      this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch));
    } else if (this.dragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        this.dragMoved = true;
        this.miningHeld = false;
        this.breakProgress = 0;
      }
      this.yaw += dx * sensitivity * 1.4;
      this.pitch -= dy * sensitivity * 1.4;
      this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch));
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.miningHeld = false;
      this.breakProgress = 0;
    }
    if (this.dragging && e.button === 0) {
      if (!this.dragMoved && this.isActive && !this.pointerLocked) {
        if (this.gameMode === 'creative') {
          this.breakTargetBlockInstant();
        }
        try {
          const res = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
          if (res && typeof res.catch === 'function') {
            res.catch(() => {});
          }
        } catch {
          // Ignore if sandboxed
        }
      }
      this.dragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.isActive) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    const len = this.hotbarSlots.length;
    this.selectedHotbarIdx = (this.selectedHotbarIdx + dir + len) % len;
    this.options.onHotbarSelect(this.selectedHotbarIdx);
  };

  private getForwardVector(): [number, number, number] {
    const cp = Math.cos(this.pitch);
    return [Math.cos(this.yaw) * cp, Math.sin(this.pitch), Math.sin(this.yaw) * cp];
  }

  private spawnBreakParticles(bx: number, by: number, bz: number, blockId: BlockId, countOverride?: number): void {
    const [r, g, b] = BLOCK_DEFS[blockId].particleColor;
    const count = countOverride ?? (this.qualityPreset === 'eco' ? 6 : 12);
    for (let i = 0; i < count; i++) {
      while (this.particles.length >= this.quality.maxParticles) {
        this.particles.shift();
      }
      this.particles.push({
        x: bx + 0.15 + Math.random() * 0.7,
        y: by + 0.15 + Math.random() * 0.7,
        z: bz + 0.15 + Math.random() * 0.7,
        vx: (Math.random() - 0.5) * 4.5,
        vy: 1.5 + Math.random() * 3.8,
        vz: (Math.random() - 0.5) * 4.5,
        r: Math.max(0, Math.min(1, r + (Math.random() - 0.5) * 0.12)),
        g: Math.max(0, Math.min(1, g + (Math.random() - 0.5) * 0.12)),
        b: Math.max(0, Math.min(1, b + (Math.random() - 0.5) * 0.12)),
        life: 0.4 + Math.random() * 0.3,
      });
    }
  }

  breakTargetBlockInstant(): void {
    if (!this.currentHit) return;
    const { bx, by, bz, block } = this.currentHit;
    if (block === BlockId.BEDROCK && this.gameMode === 'survival') return;

    const half = this.gameMode === 'creative' ? Math.floor(this.brushSize / 2) : 0;
    if (half === 0) {
      if (this.world.setBlock(bx, by, bz, BlockId.AIR)) {
        this.spawnBreakParticles(bx, by, bz, block);
        if (this.gameMode === 'survival') {
          const dropId = BLOCK_DEFS[block].dropId ?? block;
          this.inventory[dropId] = (this.inventory[dropId] ?? 0) + 1;
          this.emitInventory();
        }
      }
      return;
    }

    let particleQuota = 0;
    for (let dy = -half; dy <= half; dy++) {
      for (let dz = -half; dz <= half; dz++) {
        for (let dx = -half; dx <= half; dx++) {
          const tx = bx + dx;
          const ty = by + dy;
          const tz = bz + dz;
          const existing = this.world.getBlock(tx, ty, tz);
          if (existing === BlockId.AIR || existing === BlockId.WATER) continue;
          if (this.world.setBlock(tx, ty, tz, BlockId.AIR) && particleQuota < 18) {
            this.spawnBreakParticles(tx, ty, tz, existing, 2);
            particleQuota++;
          }
        }
      }
    }
  }

  private updateMining(dt: number): void {
    if (this.gameMode === 'creative' || !this.miningHeld || !this.currentHit || !this.isActive) {
      this.breakProgress = 0;
      this.miningTargetKey = '';
      return;
    }

    const { bx, by, bz, block } = this.currentHit;
    const def = BLOCK_DEFS[block];
    if (!Number.isFinite(def.hardness) || def.hardness <= 0) {
      this.breakProgress = 0;
      return;
    }

    const key = `${bx},${by},${bz}`;
    if (key !== this.miningTargetKey) {
      this.miningTargetKey = key;
      this.breakProgress = 0;
    }

    this.breakProgress += dt / def.hardness;
    this.mineParticleTimer += dt;
    if (this.mineParticleTimer >= 0.16) {
      this.mineParticleTimer = 0;
      this.spawnBreakParticles(bx, by, bz, block, 3);
    }

    if (this.breakProgress >= 1.0) {
      this.breakProgress = 0;
      this.miningTargetKey = '';
      this.breakTargetBlockInstant();
    }
  }

  placeTargetBlock(): void {
    if (!this.currentHit) return;
    const { bx, by, bz, nx, ny, nz } = this.currentHit;
    const px = bx + nx;
    const py = by + ny;
    const pz = bz + nz;
    const minY = this.world.config.bedrockFloor ? 1 : 0;
    if (py < minY || py >= this.world.worldHeight) return;

    const placeId = this.hotbarSlots[this.selectedHotbarIdx] ?? BlockId.GRASS;

    if (this.gameMode === 'survival') {
      const avail = this.inventory[placeId] ?? 0;
      if (avail <= 0) return;
    }

    const half = this.gameMode === 'creative' ? Math.floor(this.brushSize / 2) : 0;
    const checkPlayerOverlap = !this.flyMode && BLOCK_DEFS[placeId].solid;
    const pMinX = this.pos.x - PLAYER_RADIUS;
    const pMaxX = this.pos.x + PLAYER_RADIUS;
    const pMinY = this.pos.y;
    const pMaxY = this.pos.y + PLAYER_HEIGHT;
    const pMinZ = this.pos.z - PLAYER_RADIUS;
    const pMaxZ = this.pos.z + PLAYER_RADIUS;

    const overlapsPlayer = (tx: number, ty: number, tz: number) =>
      checkPlayerOverlap &&
      tx + 1 > pMinX &&
      tx < pMaxX &&
      ty + 1 > pMinY &&
      ty < pMaxY &&
      tz + 1 > pMinZ &&
      tz < pMaxZ;

    if (half === 0) {
      if (overlapsPlayer(px, py, pz)) return;
      if (this.world.setBlock(px, py, pz, placeId) && this.gameMode === 'survival') {
        this.inventory[placeId] = Math.max(0, (this.inventory[placeId] ?? 0) - 1);
        this.emitInventory();
      }
      return;
    }

    for (let dy = -half; dy <= half; dy++) {
      for (let dz = -half; dz <= half; dz++) {
        for (let dx = -half; dx <= half; dx++) {
          const tx = px + dx;
          const ty = py + dy;
          const tz = pz + dz;
          if (ty < minY || ty >= this.world.worldHeight) continue;
          if (overlapsPlayer(tx, ty, tz)) continue;
          const cx = Math.floor(tx / CHUNK_SIZE);
          const cz = Math.floor(tz / CHUNK_SIZE);
          this.world.getOrGenerateChunk(cx, cz);
          this.world.setBlock(tx, ty, tz, placeId);
        }
      }
    }
  }

  private collidesAt(x: number, y: number, z: number): boolean {
    const minX = Math.floor(x - PLAYER_RADIUS);
    const maxX = Math.floor(x + PLAYER_RADIUS);
    const minY = Math.floor(y);
    const maxY = Math.floor(y + PLAYER_HEIGHT);
    const minZ = Math.floor(z - PLAYER_RADIUS);
    const maxZ = Math.floor(z + PLAYER_RADIUS);

    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        for (let bx = minX; bx <= maxX; bx++) {
          const b = this.world.getBlock(bx, by, bz);
          if (BLOCK_DEFS[b].solid) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private applyDamage(amount: number): void {
    if (this.gameMode !== 'survival' || amount <= 0) return;
    this.health = Math.max(0, this.health - amount);
    this.damageFlash = 1.0;
    if (this.health <= 0) {
      this.health = this.maxHealth;
      this.oxygen = 10;
      this.spawnPlayerSafely();
    }
  }

  private updatePlayer(dt: number): void {
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    }

    if (!this.isActive) {
      this.yaw += dt * 0.05;
      return;
    }

    const lookSpeed = 1.9;
    if (this.keys.has('ArrowLeft')) this.yaw -= lookSpeed * dt;
    if (this.keys.has('ArrowRight')) this.yaw += lookSpeed * dt;
    if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.54, this.pitch + lookSpeed * dt);
    if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.54, this.pitch - lookSpeed * dt);

    const forwardX = Math.cos(this.yaw);
    const forwardZ = Math.sin(this.yaw);
    const rightX = -forwardZ;
    const rightZ = forwardX;

    let moveForward = 0;
    let moveRight = 0;
    if (this.keys.has('KeyW')) moveForward += 1;
    if (this.keys.has('KeyS')) moveForward -= 1;
    if (this.keys.has('KeyD')) moveRight += 1;
    if (this.keys.has('KeyA')) moveRight -= 1;

    const moveLen = Math.hypot(moveForward, moveRight);
    if (moveLen > 0) {
      moveForward /= moveLen;
      moveRight /= moveLen;
    }

    const sprinting =
      !this.flyMode &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) &&
      moveForward > 0;
    const targetFov = sprinting ? 76 : 70;
    this.currentFov = lerp(this.currentFov, targetFov, Math.min(1, dt * 10));

    const feetBlock = this.world.getBlock(
      Math.floor(this.pos.x),
      Math.floor(this.pos.y + 0.2),
      Math.floor(this.pos.z),
    );
    const headBlock = this.world.getBlock(
      Math.floor(this.pos.x),
      Math.floor(this.pos.y + EYE_HEIGHT),
      Math.floor(this.pos.z),
    );
    this.inWater = feetBlock === BlockId.WATER;
    this.headInWater = headBlock === BlockId.WATER;

    const baseSpeed = this.flyMode ? 14.5 : this.inWater ? 3.5 : sprinting ? 7.6 : 5.1;
    const wishX = (forwardX * moveForward + rightX * moveRight) * baseSpeed;
    const wishZ = (forwardZ * moveForward + rightZ * moveRight) * baseSpeed;

    if (this.flyMode && this.gameMode === 'creative') {
      this.vel.x = lerp(this.vel.x, wishX, Math.min(1, dt * 12));
      this.vel.z = lerp(this.vel.z, wishZ, Math.min(1, dt * 12));
      let wishY = 0;
      if (this.keys.has('Space')) wishY += 10;
      if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyC')) wishY -= 10;
      this.vel.y = lerp(this.vel.y, wishY, Math.min(1, dt * 12));

      this.pos.x += this.vel.x * dt;
      this.pos.y = Math.max(1.5, Math.min(this.world.worldHeight + 40, this.pos.y + this.vel.y * dt));
      this.pos.z += this.vel.z * dt;
      this.onGround = false;
      this.fallStartY = null;
    } else {
      this.flyMode = false;
      const accel = this.onGround ? 18 : 7;
      this.vel.x = lerp(this.vel.x, wishX, Math.min(1, dt * accel));
      this.vel.z = lerp(this.vel.z, wishZ, Math.min(1, dt * accel));

      if (this.inWater) {
        this.fallStartY = null;
        this.vel.y -= GRAVITY * 0.28 * dt;
        this.vel.y = Math.max(-4.5, this.vel.y);
        if (this.keys.has('Space')) {
          this.vel.y = 4.6;
        }
      } else {
        this.vel.y -= GRAVITY * dt;
        this.vel.y = Math.max(-36, this.vel.y);
        if (this.onGround && this.keys.has('Space')) {
          this.vel.y = JUMP_SPEED;
          this.onGround = false;
        }
      }

      const nextX = this.pos.x + this.vel.x * dt;
      if (!this.collidesAt(nextX, this.pos.y + 0.01, this.pos.z)) {
        this.pos.x = nextX;
      } else {
        this.vel.x = 0;
      }

      const nextZ = this.pos.z + this.vel.z * dt;
      if (!this.collidesAt(this.pos.x, this.pos.y + 0.01, nextZ)) {
        this.pos.z = nextZ;
      } else {
        this.vel.z = 0;
      }

      const wasOnGround = this.onGround;
      const nextY = this.pos.y + this.vel.y * dt;
      if (!this.collidesAt(this.pos.x, nextY, this.pos.z)) {
        this.pos.y = nextY;
        this.onGround = false;
        if (!this.inWater && this.vel.y < 0 && this.fallStartY === null) {
          this.fallStartY = this.pos.y;
        } else if (this.fallStartY !== null && this.pos.y > this.fallStartY) {
          this.fallStartY = this.pos.y;
        }
      } else {
        if (this.vel.y < 0) {
          this.onGround = true;
          this.pos.y = Math.floor(this.pos.y) + 0.001;
          while (this.collidesAt(this.pos.x, this.pos.y, this.pos.z) && this.pos.y < this.world.worldHeight) {
            this.pos.y = Math.floor(this.pos.y) + 1.001;
          }
          if (!wasOnGround && this.fallStartY !== null && !this.inWater) {
            const fallDist = this.fallStartY - this.pos.y;
            if (fallDist > 3.8) {
              this.applyDamage(Math.floor((fallDist - 3.5) * 2));
            }
          }
          this.fallStartY = null;
        }
        this.vel.y = 0;
      }

      // Survival underwater oxygen & passive recovery
      if (this.gameMode === 'survival') {
        if (this.headInWater) {
          this.oxygen = Math.max(0, this.oxygen - dt * 1.15);
          if (this.oxygen <= 0) {
            this.drownTick += dt;
            if (this.drownTick >= 1.0) {
              this.drownTick = 0;
              this.applyDamage(2);
            }
          }
        } else {
          this.drownTick = 0;
          this.oxygen = Math.min(10, this.oxygen + dt * 3.5);
          if (this.health < this.maxHealth) {
            this.regenTick += dt;
            if (this.regenTick >= 3.0) {
              this.regenTick = 0;
              this.health = Math.min(this.maxHealth, this.health + 1);
            }
          }
        }
      }

      if (this.pos.y < -10) {
        this.applyDamage(20);
        this.spawnPlayerSafely();
      }
    }

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && horizSpeed > 0.6) {
      this.walkBobPhase += dt * horizSpeed * 1.9;
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
  }

  private extractFrustumPlanes(m: Float32Array): void {
    const p = this.frustumPlanes;
    p[0] = m[3] + m[0]; p[1] = m[7] + m[4]; p[2] = m[11] + m[8]; p[3] = m[15] + m[12];
    p[4] = m[3] - m[0]; p[5] = m[7] - m[4]; p[6] = m[11] - m[8]; p[7] = m[15] - m[12];
    p[8] = m[3] + m[1]; p[9] = m[7] + m[5]; p[10] = m[11] + m[9]; p[11] = m[15] + m[13];
    p[12] = m[3] - m[1]; p[13] = m[7] - m[5]; p[14] = m[11] - m[9]; p[15] = m[15] - m[13];
    p[16] = m[3] + m[2]; p[17] = m[7] + m[6]; p[18] = m[11] + m[10]; p[19] = m[15] + m[14];
    p[20] = m[3] - m[2]; p[21] = m[7] - m[6]; p[22] = m[11] - m[10]; p[23] = m[15] - m[14];
  }

  private isChunkInFrustum(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): boolean {
    const p = this.frustumPlanes;
    for (let i = 0; i < 24; i += 4) {
      const nx = p[i];
      const ny = p[i + 1];
      const nz = p[i + 2];
      const d = p[i + 3];
      const px = nx >= 0 ? maxX : minX;
      const py = ny >= 0 ? maxY : minY;
      const pz = nz >= 0 ? maxZ : minZ;
      if (nx * px + ny * py + nz * pz + d < 0) {
        return false;
      }
    }
    return true;
  }

  private getAtmosphere(): {
    sunDir: [number, number, number];
    sunColor: [number, number, number];
    ambientColor: [number, number, number];
    zenithColor: [number, number, number];
    horizonColor: [number, number, number];
    sunDiskColor: [number, number, number];
    label: string;
  } {
    const angle = this.timeOfDay * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle) * 0.88;
    const sunZ = 0.42;
    const len = Math.hypot(sunX, sunY, sunZ);
    const sunDir: [number, number, number] = [sunX / len, sunY / len, sunZ / len];

    const day = Math.max(0, Math.min(1, (sunY + 0.18) / 0.55));
    const twilight = Math.max(0, 1 - Math.abs(sunY) * 4.2);

    let zenithColor = lerpVec3([0.03, 0.05, 0.11], [0.22, 0.50, 0.88], day);
    let horizonColor = lerpVec3([0.06, 0.09, 0.17], [0.64, 0.80, 0.96], day);
    horizonColor = lerpVec3(horizonColor, [0.88, 0.47, 0.28], twilight * 0.72);
    zenithColor = lerpVec3(zenithColor, [0.28, 0.30, 0.54], twilight * 0.5);

    let sunColor = lerpVec3([0.08, 0.10, 0.18], [1.0, 0.96, 0.88], day);
    sunColor = lerpVec3(sunColor, [1.0, 0.62, 0.36], twilight * 0.65);

    const ambientColor = lerpVec3([0.16, 0.20, 0.30], [0.64, 0.70, 0.78], day);
    const sunDiskColor = lerpVec3([1.0, 0.58, 0.30], [1.0, 0.98, 0.90], Math.max(0, sunY));

    let label = 'Daylight';
    if (sunY < -0.08) label = 'Starlight Night';
    else if (twilight > 0.45) label = sunX > 0 ? 'Dawn' : 'Golden Sunset';

    return { sunDir, sunColor, ambientColor, zenithColor, horizonColor, sunDiskColor, label };
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      if (document.hidden) {
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;
      this.elapsedTime += dt;

      if (this.autoCycleTime) {
        this.timeOfDay = (this.timeOfDay + dt * 0.0045) % 1.0;
      }

      this.updatePlayer(dt);
      this.updateParticles(dt);

      const gl = this.gl;
      const { activeChunks, totalTriangles, totalCulledFaces } = this.world.updateChunksAround(
        gl,
        this.pos.x,
        this.pos.z,
        this.renderDistance,
        this.quality.computeAO,
        this.quality.meshBudgetMs,
        this.quality.maxGeneratePerFrame,
      );

      const bobOffset =
        !this.flyMode && this.onGround && Math.hypot(this.vel.x, this.vel.z) > 0.6
          ? Math.sin(this.walkBobPhase) * 0.035
          : 0;
      const camX = this.pos.x;
      const camY = this.pos.y + EYE_HEIGHT + bobOffset;
      const camZ = this.pos.z;

      const fwd = this.getForwardVector();
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const fovRad = (this.currentFov * Math.PI) / 180;
      const farPlane = (this.renderDistance + 2) * CHUNK_SIZE * 1.4;

      perspectiveMat4(this.projMat, fovRad, aspect, 0.1, farPlane);
      lookAtMat4(
        this.viewMat,
        camX,
        camY,
        camZ,
        camX + fwd[0],
        camY + fwd[1],
        camZ + fwd[2],
      );
      multiplyMat4(this.viewProjMat, this.projMat, this.viewMat);
      this.extractFrustumPlanes(this.viewProjMat);

      this.currentHit = raycastVoxel(
        camX,
        camY,
        camZ,
        fwd[0],
        fwd[1],
        fwd[2],
        6.5,
        this.world.getBlock,
      );
      this.updateMining(dt);

      const atm = this.getAtmosphere();
      const fogEnd = this.renderDistance * CHUNK_SIZE * 0.96;
      const fogStart = fogEnd * 0.48;

      gl.clearColor(atm.horizonColor[0], atm.horizonColor[1], atm.horizonColor[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      let drawCalls = 0;
      let culledChunks = 0;

      // 1. Sky Dome Pass
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.skyProg);

      const rightVec: [number, number, number] = [this.viewMat[0], this.viewMat[4], this.viewMat[8]];
      const upVec: [number, number, number] = [this.viewMat[1], this.viewMat[5], this.viewMat[9]];
      gl.uniform3fv(this.uSky.cameraForward, fwd);
      gl.uniform3fv(this.uSky.cameraRight, rightVec);
      gl.uniform3fv(this.uSky.cameraUp, upVec);
      gl.uniform1f(this.uSky.tanHalfFov, Math.tan(fovRad / 2));
      gl.uniform1f(this.uSky.aspect, aspect);
      gl.uniform3fv(this.uSky.sunDir, atm.sunDir);
      gl.uniform3fv(this.uSky.zenithColor, atm.zenithColor);
      gl.uniform3fv(this.uSky.horizonColor, atm.horizonColor);
      gl.uniform3fv(this.uSky.sunDiskColor, atm.sunDiskColor);

      gl.bindVertexArray(this.skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      drawCalls++;

      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);

      const visibleSections: { cx: number; cz: number; sec: ChunkSectionRender }[] = [];
      for (let i = 0; i < activeChunks.length; i++) {
        const chunk = activeChunks[i];
        const minX = chunk.cx * CHUNK_SIZE;
        const minZ = chunk.cz * CHUNK_SIZE;
        for (let sy = 0; sy < chunk.numSections; sy++) {
          const sec = chunk.sections[sy];
          if (!sec.solidMesh && !sec.waterMesh) continue;
          const minY = sy * SECTION_HEIGHT;
          if (
            this.isChunkInFrustum(
              minX,
              minY,
              minZ,
              minX + CHUNK_SIZE,
              minY + SECTION_HEIGHT,
              minZ + CHUNK_SIZE,
            )
          ) {
            visibleSections.push({ cx: chunk.cx, cz: chunk.cz, sec });
          } else {
            culledChunks++;
          }
        }
      }

      // 2. Opaque & Alpha-Cutout Terrain Pass
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);

      gl.useProgram(this.terrainProg);
      gl.uniformMatrix4fv(this.uTerrain.viewProj, false, this.viewProjMat);
      gl.uniform3f(this.uTerrain.cameraPos, camX, camY, camZ);
      gl.uniform1i(this.uTerrain.atlas, 0);
      gl.uniform3fv(this.uTerrain.sunDir, atm.sunDir);
      gl.uniform3fv(this.uTerrain.sunColor, atm.sunColor);
      gl.uniform3fv(this.uTerrain.ambientColor, atm.ambientColor);
      gl.uniform3fv(this.uTerrain.fogColor, atm.horizonColor);
      gl.uniform1f(this.uTerrain.fogStart, fogStart);
      gl.uniform1f(this.uTerrain.fogEnd, fogEnd);
      gl.uniform1f(this.uTerrain.useAO, this.quality.computeAO ? 1.0 : 0.0);

      for (let i = 0; i < visibleSections.length; i++) {
        const { cx, cz, sec } = visibleSections[i];
        if (!sec.solidMesh) continue;
        gl.uniform3f(
          this.uTerrain.chunkOrigin,
          cx * CHUNK_SIZE,
          sec.sy * SECTION_HEIGHT,
          cz * CHUNK_SIZE,
        );
        gl.bindVertexArray(sec.solidMesh.vao);
        gl.drawElements(gl.TRIANGLES, sec.solidMesh.indexCount, sec.solidMesh.indexType, 0);
        drawCalls++;
      }

      // 3. Translucent Water Pass
      let hasWater = false;
      for (let i = 0; i < visibleSections.length; i++) {
        if (visibleSections[i].sec.waterMesh) {
          hasWater = true;
          break;
        }
      }

      if (hasWater) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);

        gl.useProgram(this.waterProg);
        gl.uniformMatrix4fv(this.uWater.viewProj, false, this.viewProjMat);
        gl.uniform3f(this.uWater.cameraPos, camX, camY, camZ);
        gl.uniform1f(this.uWater.time, this.elapsedTime);
        gl.uniform1f(this.uWater.animateWater, this.quality.animateWater ? 1.0 : 0.0);
        gl.uniform1i(this.uWater.atlas, 0);
        gl.uniform3fv(this.uWater.sunDir, atm.sunDir);
        gl.uniform3fv(this.uWater.sunColor, atm.sunColor);
        gl.uniform3fv(this.uWater.ambientColor, atm.ambientColor);
        gl.uniform3fv(this.uWater.fogColor, atm.horizonColor);
        gl.uniform1f(this.uWater.fogStart, fogStart);
        gl.uniform1f(this.uWater.fogEnd, fogEnd);

        for (let i = 0; i < visibleSections.length; i++) {
          const { cx, cz, sec } = visibleSections[i];
          if (!sec.waterMesh) continue;
          gl.uniform3f(
            this.uWater.chunkOrigin,
            cx * CHUNK_SIZE,
            sec.sy * SECTION_HEIGHT,
            cz * CHUNK_SIZE,
          );
          gl.bindVertexArray(sec.waterMesh.vao);
          gl.drawElements(gl.TRIANGLES, sec.waterMesh.indexCount, sec.waterMesh.indexType, 0);
          drawCalls++;
        }

        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
      }

      // 4. Particles Pass
      if (this.particles.length > 0) {
        const count = this.particles.length;
        for (let i = 0; i < count; i++) {
          const p = this.particles[i];
          const off = i * 6;
          this.particleFloatBuf[off] = p.x;
          this.particleFloatBuf[off + 1] = p.y;
          this.particleFloatBuf[off + 2] = p.z;
          this.particleFloatBuf[off + 3] = p.r;
          this.particleFloatBuf[off + 4] = p.g;
          this.particleFloatBuf[off + 5] = p.b;
        }
        gl.useProgram(this.particleProg);
        gl.uniformMatrix4fv(this.uParticle.viewProj, false, this.viewProjMat);
        gl.bindVertexArray(this.particleVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particleFloatBuf.subarray(0, count * 6));
        gl.drawArrays(gl.POINTS, 0, count);
        drawCalls++;
      }

      // 5. Targeted Block Selection Wireframe Pass
      if (this.currentHit && this.isActive) {
        gl.useProgram(this.lineProg);
        gl.uniformMatrix4fv(this.uLine.viewProj, false, this.viewProjMat);
        const brushHalf = this.gameMode === 'creative' ? Math.floor(this.brushSize / 2) : 0;
        const boxScale = (this.gameMode === 'creative' ? this.brushSize : 1) + 0.006;
        gl.uniform3f(
          this.uLine.offset,
          this.currentHit.bx - brushHalf - 0.003,
          this.currentHit.by - brushHalf - 0.003,
          this.currentHit.bz - brushHalf - 0.003,
        );
        gl.uniform1f(this.uLine.scale, boxScale);
        const cr = this.breakProgress > 0 || brushHalf > 0 ? 0.96 : 0.08;
        const cg = this.breakProgress > 0 || brushHalf > 0 ? 0.72 : 0.08;
        const cb = this.breakProgress > 0 || brushHalf > 0 ? 0.22 : 0.10;
        gl.uniform4f(this.uLine.color, cr, cg, cb, 0.92);
        gl.bindVertexArray(this.boxVao);
        gl.drawArrays(gl.LINES, 0, 24);
        drawCalls++;
      }

      gl.bindVertexArray(null);

      this.fpsFrames++;
      this.fpsTimer += dt;
      if (this.fpsTimer >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
        this.fpsFrames = 0;
        this.fpsTimer = 0;
      }

      this.telemetryTimer += dt;
      if (this.telemetryTimer >= 0.08) {
        this.telemetryTimer = 0;
        this.options.onTelemetry({
          fps: this.currentFps,
          x: this.pos.x,
          y: this.pos.y,
          z: this.pos.z,
          chunkX: Math.floor(this.pos.x / CHUNK_SIZE),
          chunkZ: Math.floor(this.pos.z / CHUNK_SIZE),
          yawDeg: Math.round(((this.yaw * 180) / Math.PI) % 360),
          pitchDeg: Math.round((this.pitch * 180) / Math.PI),
          drawCalls,
          culledChunks,
          triangles: totalTriangles,
          culledFaces: totalCulledFaces,
          loadedChunks: activeChunks.length,
          worldHeight: this.world.worldHeight,
          groundDepth: this.world.config.groundDepth,
          brushSize: this.brushSize,
          gameMode: this.gameMode,
          flyMode: this.flyMode,
          onGround: this.onGround,
          inWater: this.inWater,
          headInWater: this.headInWater,
          health: this.health,
          maxHealth: this.maxHealth,
          oxygen: this.oxygen,
          damageFlash: this.damageFlash,
          breakProgress: this.breakProgress,
          pointerLocked: this.pointerLocked,
          targetBlock: this.currentHit ? BLOCK_DEFS[this.currentHit.block].name : null,
          timeOfDayLabel: atm.label,
        });
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }
}
