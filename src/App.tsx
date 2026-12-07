import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Code2,
  Compass,
  Cpu,
  Droplets,
  Feather,
  Footprints,
  Globe2,
  Grid3x3,
  Hammer,
  Heart,
  Layers,
  Pause,
  Pickaxe,
  Play,
  PlusSquare,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { BLOCK_DEFS, BlockId, DEFAULT_HOTBAR_SLOTS } from './engine/blocks';
import { PrefabAsset } from './engine/prefabs';
import {
  BrushSize,
  EngineTelemetry,
  GameMode,
  QUALITY_PRESETS,
  QualityPreset,
  VoxelEngine,
  detectRecommendedPreset,
} from './engine/renderer';
import { DEFAULT_WORLD_CONFIG, WorldGenConfig, computeWorldHeight } from './engine/world';
import { AssetsLibraryModal } from './components/AssetsLibraryModal';
import { CppSourceModal } from './components/CppSourceModal';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { WorldBuilderModal } from './components/WorldBuilderModal';

const INITIAL_TELEMETRY: EngineTelemetry = {
  fps: 60,
  x: 8.5,
  y: 44,
  z: 8.5,
  chunkX: 0,
  chunkZ: 0,
  yawDeg: -37,
  pitchDeg: -10,
  drawCalls: 0,
  culledChunks: 0,
  triangles: 0,
  culledFaces: 0,
  loadedChunks: 0,
  worldHeight: computeWorldHeight(DEFAULT_WORLD_CONFIG),
  groundDepth: DEFAULT_WORLD_CONFIG.groundDepth,
  brushSize: 1,
  gameMode: 'survival',
  flyMode: false,
  onGround: false,
  inWater: false,
  headInWater: false,
  health: 20,
  maxHealth: 20,
  oxygen: 10,
  damageFlash: 0,
  breakProgress: 0,
  pointerLocked: false,
  targetBlock: null,
  timeOfDayLabel: 'Daylight',
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<VoxelEngine | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [showDebug, setShowDebug] = useState(true);
  const [showCppSource, setShowCppSource] = useState(false);
  const [showAssetsLibrary, setShowAssetsLibrary] = useState(false);
  const [showWorldBuilder, setShowWorldBuilder] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [hotbarSlots, setHotbarSlots] = useState<BlockId[]>([...DEFAULT_HOTBAR_SLOTS]);
  const [inventory, setInventory] = useState<Record<number, number>>({});
  const [hotbarIcons, setHotbarIcons] = useState<Record<number, string>>({});
  const [tileDataUrls, setTileDataUrls] = useState<Record<number, string>>({});
  const [atlasDataUrl, setAtlasDataUrl] = useState('');

  // World & engine configuration state
  const [worldConfig, setWorldConfig] = useState<WorldGenConfig>(DEFAULT_WORLD_CONFIG);
  const [gameMode, setGameMode] = useState<GameMode>('survival');
  const [brushSize, setBrushSize] = useState<BrushSize>(1);
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>(() => detectRecommendedPreset());
  const [seedInput, setSeedInput] = useState(String(DEFAULT_WORLD_CONFIG.seed));
  const [renderDistance, setRenderDistance] = useState(
    () => QUALITY_PRESETS[detectRecommendedPreset()].defaultRenderDistance,
  );
  const [flyMode, setFlyMode] = useState(false);
  const [autoCycleTime, setAutoCycleTime] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const engine = new VoxelEngine(canvas, {
        initialPreset: qualityPreset,
        initialMode: gameMode,
        initialWorldConfig: worldConfig,
        onTelemetry: (data) => {
          setTelemetry(data);
          setFlyMode(data.flyMode);
          setGameMode(data.gameMode);
          setBrushSize(data.brushSize);
        },
        onHotbarSelect: (idx) => setSelectedSlot(idx),
        onBrushChange: (size) => setBrushSize(size),
        onInventoryChange: (inv, slots) => {
          setInventory(inv);
          setHotbarSlots(slots);
        },
        onPauseRequest: () => setIsPlaying(false),
        onContextLost: (lost) => setContextLost(lost),
      });
      engineRef.current = engine;
      setHotbarIcons(engine.hotbarIcons);
      setTileDataUrls(engine.tileDataUrls);
      setAtlasDataUrl(engine.atlasDataUrl);

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL2 context.');
    }
  }, []);

  // Global shortcuts: F3 Debug, G Assets Library, N World Builder, M Game Mode, Esc Pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'F3') {
        e.preventDefault();
        setShowDebug((prev) => !prev);
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        if (showAssetsLibrary) {
          setShowAssetsLibrary(false);
        } else {
          engineRef.current?.releaseGameplayFocus();
          setIsPlaying(false);
          setShowCppSource(false);
          setShowWorldBuilder(false);
          setShowAssetsLibrary(true);
        }
      } else if (e.code === 'KeyN') {
        e.preventDefault();
        if (showWorldBuilder) {
          setShowWorldBuilder(false);
        } else {
          engineRef.current?.releaseGameplayFocus();
          setIsPlaying(false);
          setShowCppSource(false);
          setShowAssetsLibrary(false);
          setShowWorldBuilder(true);
        }
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        const next: GameMode = gameMode === 'survival' ? 'creative' : 'survival';
        setGameMode(next);
        engineRef.current?.setGameMode(next);
      } else if (e.code === 'Escape') {
        if (showWorldBuilder) {
          setShowWorldBuilder(false);
        } else if (showAssetsLibrary) {
          setShowAssetsLibrary(false);
        } else if (showCppSource) {
          setShowCppSource(false);
        } else if (isPlaying) {
          engineRef.current?.releaseGameplayFocus();
          setIsPlaying(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlaying, showCppSource, showAssetsLibrary, showWorldBuilder, gameMode]);

  const handleEnterWorld = () => {
    setShowCppSource(false);
    setShowAssetsLibrary(false);
    setShowWorldBuilder(false);
    setIsPlaying(true);
    engineRef.current?.requestGameplayFocus();
  };

  const handleOpenMenu = () => {
    engineRef.current?.releaseGameplayFocus();
    setIsPlaying(false);
  };

  const handleModeChange = (mode: GameMode) => {
    setGameMode(mode);
    engineRef.current?.setGameMode(mode);
  };

  const handleToggleFly = () => {
    const eng = engineRef.current;
    if (!eng || eng.gameMode !== 'creative') return;
    eng.flyMode = !eng.flyMode;
    eng.vel.y = 0;
    setFlyMode(eng.flyMode);
  };

  const handleRenderDistChange = (val: number) => {
    setRenderDistance(val);
    if (engineRef.current) {
      engineRef.current.renderDistance = val;
    }
  };

  const handleQualityPresetChange = (preset: QualityPreset) => {
    setQualityPreset(preset);
    setRenderDistance(QUALITY_PRESETS[preset].defaultRenderDistance);
    engineRef.current?.setQualityPreset(preset);
  };

  const handleTimePreset = (preset: 'dawn' | 'noon' | 'sunset' | 'night') => {
    engineRef.current?.setTimePreset(preset);
  };

  const handleToggleAutoCycle = () => {
    const next = !autoCycleTime;
    setAutoCycleTime(next);
    if (engineRef.current) {
      engineRef.current.autoCycleTime = next;
    }
  };

  const handleCycleBrush = () => {
    const next: BrushSize = brushSize === 1 ? 3 : brushSize === 3 ? 5 : 1;
    setBrushSize(next);
    engineRef.current?.setBrushSize(next);
  };

  const handleRegenerateWorld = () => {
    const parsed = parseInt(seedInput, 10);
    const nextSeed = Number.isFinite(parsed) ? parsed : Math.floor(Math.random() * 90000) + 1000;
    const nextCfg = { ...worldConfig, seed: nextSeed };
    setSeedInput(String(nextSeed));
    setWorldConfig(nextCfg);
    engineRef.current?.applyWorldConfig(nextCfg);
  };

  const handleRandomSeed = () => {
    const nextSeed = Math.floor(Math.random() * 900000) + 10000;
    const nextCfg = { ...worldConfig, seed: nextSeed };
    setSeedInput(String(nextSeed));
    setWorldConfig(nextCfg);
    engineRef.current?.applyWorldConfig(nextCfg);
  };

  const handleApplyWorldConfig = (nextCfg: WorldGenConfig) => {
    setWorldConfig(nextCfg);
    setSeedInput(String(nextCfg.seed));
    engineRef.current?.applyWorldConfig(nextCfg);
  };

  const handleSelectHotbar = (idx: number) => {
    setSelectedSlot(idx);
    if (engineRef.current) {
      engineRef.current.selectedHotbarIdx = idx;
    }
  };

  const handleEquipFromLibrary = (blockId: BlockId) => {
    engineRef.current?.assignHotbarBlock(blockId, selectedSlot);
  };

  const handleSpawnPrefab = (prefab: PrefabAsset) => {
    engineRef.current?.spawnPrefab(prefab.blocks);
  };

  const activeBlockDef = BLOCK_DEFS[hotbarSlots[selectedSlot] ?? hotbarSlots[0]];

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-zinc-950">
      {/* Full-viewport OpenGL / WebGL2 Voxel Canvas */}
      <canvas
        ref={canvasRef}
        className="block w-full h-full cursor-crosshair"
        aria-label="3D Voxel World Viewport"
      />

      {/* Survival Damage Vignette */}
      {telemetry.damageFlash > 0 && (
        <div
          className="pointer-events-none fixed inset-0 z-10 bg-red-600/30 transition-opacity"
          style={{ opacity: telemetry.damageFlash }}
        />
      )}

      {/* Offline Connectivity Banner */}
      <OfflineBanner />

      {/* WebGL Error / Context Loss Fallback */}
      {(webglError || contextLost) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/90 backdrop-blur-md p-6">
          <div className="max-w-md w-full bg-zinc-900 border border-white/10 rounded-xl p-6 text-center space-y-3">
            <h2 className="text-lg font-semibold text-zinc-100">
              {contextLost ? 'Graphics Context Suspended' : 'WebGL2 Unavailable'}
            </h2>
            <p className="text-sm text-zinc-400">
              {webglError ??
                'Your browser temporarily paused GPU rendering. Wait a moment or reload to restore the 3D viewport.'}
            </p>
          </div>
        </div>
      )}

      {/* Center Crosshair + Survival Mining Progress Ring */}
      {isPlaying && !showCppSource && !showAssetsLibrary && !showWorldBuilder && !webglError && (
        <div className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-center">
          <div className="relative w-5 h-5 flex items-center justify-center">
            <div className="absolute w-4 h-0.5 bg-white/90 shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
            <div className="absolute h-4 w-0.5 bg-white/90 shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
          </div>
          {telemetry.breakProgress > 0 && (
            <div className="mt-3 w-16 h-1.5 rounded-full bg-black/60 border border-white/20 overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${Math.min(100, telemetry.breakProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Top HUD: Compact Coordinates & Engine Metrics + Action Buttons */}
      <header className="pointer-events-none fixed top-4 left-4 right-4 z-20 flex items-start justify-between gap-4">
        <div className="pointer-events-auto flex flex-col gap-1.5 bg-zinc-950/55 backdrop-blur-md border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-200 shadow-lg">
          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span className="font-semibold text-amber-300">{telemetry.fps} FPS</span>
            <span aria-hidden="true" className="text-zinc-600">&middot;</span>
            <span>
              XYZ {telemetry.x.toFixed(1)} / {telemetry.y.toFixed(1)} / {telemetry.z.toFixed(1)}
            </span>
            <span aria-hidden="true" className="text-zinc-600 hidden sm:inline">&middot;</span>
            <span className="hidden sm:inline text-zinc-300 capitalize">{gameMode}</span>
          </div>

          {showDebug && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-400 tabular-nums border-t border-white/10 pt-1.5">
              <span>Ground {telemetry.groundDepth}m / {telemetry.worldHeight}m</span>
              <span aria-hidden="true" className="text-zinc-600">&middot;</span>
              <span>{telemetry.triangles.toLocaleString()} tris</span>
              <span aria-hidden="true" className="text-zinc-600">&middot;</span>
              <span>{telemetry.culledFaces.toLocaleString()} culled faces</span>
              <span aria-hidden="true" className="text-zinc-600">&middot;</span>
              <span>{telemetry.culledChunks} frustum-culled</span>
              <span aria-hidden="true" className="text-zinc-600">&middot;</span>
              <span>{telemetry.drawCalls} draws</span>
              {telemetry.targetBlock && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">&middot;</span>
                  <span className="text-zinc-200">Target: {telemetry.targetBlock}</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: Quick Actions */}
        <div className="pointer-events-auto flex items-center gap-2 flex-wrap justify-end">
          <button
            onClick={() => handleModeChange(gameMode === 'survival' ? 'creative' : 'survival')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border backdrop-blur-md transition-colors whitespace-nowrap shrink-0 ${
              gameMode === 'creative'
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
            }`}
            title="Switch Survival / Creative Mode (M)"
          >
            {gameMode === 'creative' ? <Sparkles className="w-3.5 h-3.5" /> : <Pickaxe className="w-3.5 h-3.5" />}
            <span className="capitalize">{gameMode}</span>
          </button>

          {gameMode === 'creative' && (
            <>
              <button
                onClick={handleToggleFly}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border backdrop-blur-md transition-colors whitespace-nowrap shrink-0 ${
                  flyMode
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-zinc-950/55 text-zinc-200 border-white/10 hover:bg-zinc-900/80'
                }`}
                title="Toggle Flight (F)"
              >
                {flyMode ? <Feather className="w-3.5 h-3.5" /> : <Footprints className="w-3.5 h-3.5" />}
                <span>{flyMode ? 'Fly' : 'Walk'}</span>
              </button>

              <button
                onClick={handleCycleBrush}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border backdrop-blur-md transition-colors whitespace-nowrap shrink-0 ${
                  brushSize > 1
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    : 'bg-zinc-950/55 text-zinc-200 border-white/10 hover:bg-zinc-900/80'
                }`}
                title="Cycle Creative Sculpting Brush (B)"
              >
                <Grid3x3 className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{brushSize}x{brushSize}</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              engineRef.current?.releaseGameplayFocus();
              setIsPlaying(false);
              setShowCppSource(false);
              setShowAssetsLibrary(false);
              setShowWorldBuilder(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-950/55 hover:bg-zinc-900/80 border border-white/10 backdrop-blur-md rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Configure Ground Depth & World Generation (N)"
          >
            <Globe2 className="w-3.5 h-3.5 text-amber-400" />
            <span>World Builder</span>
          </button>

          <button
            onClick={() => {
              engineRef.current?.releaseGameplayFocus();
              setIsPlaying(false);
              setShowCppSource(false);
              setShowWorldBuilder(false);
              setShowAssetsLibrary(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-950/55 hover:bg-zinc-900/80 border border-white/10 backdrop-blur-md rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Open In-Game Assets Library (G)"
          >
            <Box className="w-3.5 h-3.5 text-amber-400" />
            <span>Assets</span>
          </button>

          <button
            onClick={() => setShowDebug((d) => !d)}
            className="hidden md:flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-950/55 hover:bg-zinc-900/80 border border-white/10 backdrop-blur-md rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Toggle Renderer Metrics (F3)"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Metrics</span>
          </button>

          <button
            onClick={() => {
              engineRef.current?.releaseGameplayFocus();
              setIsPlaying(false);
              setShowAssetsLibrary(false);
              setShowCppSource(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-zinc-950/55 hover:bg-zinc-900/80 border border-white/10 backdrop-blur-md rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="w-3.5 h-3.5 text-amber-400" />
            <span>C++ Source</span>
          </button>

          <button
            onClick={isPlaying ? handleOpenMenu : handleEnterWorld}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-sm"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Menu' : 'Play'}</span>
          </button>
        </div>
      </header>

      {/* Bottom HUD: Survival Health/Oxygen + Block Name + Hotbar */}
      <footer className="pointer-events-none fixed bottom-4 left-4 right-4 z-20 flex flex-col items-center gap-2">
        {isPlaying && (
          <div className="pointer-events-auto flex items-center gap-2">
            <div className="px-3 py-1 rounded-md bg-zinc-950/60 backdrop-blur-sm border border-white/10 text-xs font-medium text-zinc-100">
              {activeBlockDef.name}
            </div>
            {!telemetry.pointerLocked && (
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  onClick={() => engineRef.current?.breakTargetBlockInstant()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-950/65 hover:bg-zinc-900 border border-white/10 text-xs text-zinc-200 transition-colors"
                >
                  <Hammer className="w-3 h-3 text-rose-400" />
                  <span>Break (Q)</span>
                </button>
                <button
                  onClick={() => engineRef.current?.placeTargetBlock()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-950/65 hover:bg-zinc-900 border border-white/10 text-xs text-zinc-200 transition-colors"
                >
                  <PlusSquare className="w-3 h-3 text-emerald-400" />
                  <span>Place (E)</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Survival Vitals Row (10 Hearts + Oxygen Bubbles underwater) */}
        {gameMode === 'survival' && (
          <div className="flex items-center justify-between w-full max-w-[464px] px-1">
            <div className="flex items-center gap-0.5 bg-zinc-950/55 backdrop-blur-sm px-2 py-1 rounded-md border border-white/10">
              {Array.from({ length: 10 }).map((_, i) => {
                const hpForHeart = telemetry.health - i * 2;
                const filled = hpForHeart >= 2;
                const half = hpForHeart === 1;
                return (
                  <Heart
                    key={i}
                    className={`w-3.5 h-3.5 ${
                      filled
                        ? 'text-rose-500 fill-rose-500'
                        : half
                          ? 'text-rose-400 fill-rose-400/50'
                          : 'text-zinc-600'
                    }`}
                  />
                );
              })}
            </div>

            {telemetry.headInWater && (
              <div className="flex items-center gap-0.5 bg-zinc-950/55 backdrop-blur-sm px-2 py-1 rounded-md border border-white/10">
                {Array.from({ length: 10 }).map((_, i) => {
                  const full = telemetry.oxygen >= i + 1;
                  return (
                    <Droplets
                      key={i}
                      className={`w-3.5 h-3.5 ${full ? 'text-sky-400 fill-sky-400' : 'text-zinc-600'}`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Hotbar */}
        <div className="pointer-events-auto flex items-center gap-1 p-1.5 bg-zinc-950/70 backdrop-blur-md border border-white/15 rounded-xl shadow-2xl max-w-full overflow-x-auto">
          {hotbarSlots.map((blockId, idx) => {
            const def = BLOCK_DEFS[blockId];
            const active = idx === selectedSlot;
            const iconSrc = hotbarIcons[blockId];
            const count = inventory[blockId] ?? 0;
            const emptyInSurvival = gameMode === 'survival' && count <= 0;
            return (
              <button
                key={`${idx}-${blockId}`}
                onClick={() => handleSelectHotbar(idx)}
                title={`[${idx + 1}] ${def.name}`}
                className={`relative w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-lg flex items-center justify-center transition-transform ${
                  active
                    ? 'bg-white/20 ring-2 ring-amber-400 scale-105'
                    : 'bg-white/5 hover:bg-white/10'
                } ${emptyInSurvival ? 'opacity-45' : ''}`}
              >
                {iconSrc && (
                  <img
                    src={iconSrc}
                    alt={def.name}
                    className="w-8 h-8 sm:w-9 sm:h-9 pointer-events-none"
                    style={{ imageRendering: 'pixelated' }}
                  />
                )}
                <span className="absolute top-0.5 left-1 text-[10px] font-mono text-zinc-300/80">
                  {idx + 1}
                </span>
                {gameMode === 'survival' && (
                  <span className="absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold text-zinc-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </footer>

      {/* Launch / World Settings Overlay */}
      {!isPlaying && !showCppSource && !showAssetsLibrary && !showWorldBuilder && !webglError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-zinc-950/45 backdrop-blur-[3px] p-4">
          <div className="w-full max-w-2xl bg-zinc-950/90 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-5 max-h-[92vh] overflow-y-auto code-scroll">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  VoxelCraft GL
                </h1>
                <p className="text-sm text-zinc-300">
                  Offline-ready OpenGL / WebGL2 voxel sandbox with Survival &amp; Creative modes and native Windows C++17 build.
                </p>
              </div>
              <button
                onClick={handleEnterWorld}
                className="flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Enter World</span>
              </button>
            </div>

            {/* Game Mode Selector */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-300">Game Mode</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => handleModeChange('survival')}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-colors ${
                    gameMode === 'survival'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-zinc-100'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  <Pickaxe className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold">Survival Mode</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Mine &amp; collect blocks, block hardness, fall damage, health &amp; oxygen
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => handleModeChange('creative')}
                  className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-colors ${
                    gameMode === 'creative'
                      ? 'bg-sky-500/15 border-sky-400/40 text-zinc-100'
                      : 'bg-zinc-900 border-white/10 text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold">Creative Mode</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Unlimited blocks, instant break, free flight (F), and prefab spawning
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* World & Engine Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label
                  htmlFor="world-seed"
                  className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                >
                  <Compass className="w-3.5 h-3.5 text-amber-400" />
                  <span>Terrain Seed</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="world-seed"
                    type="text"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-zinc-900 border border-white/10 rounded-lg focus:outline-none focus:border-amber-400"
                  />
                  <button
                    onClick={handleRegenerateWorld}
                    className="px-3 py-2 text-xs font-medium text-zinc-200 bg-white/10 hover:bg-white/15 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Build
                  </button>
                  <button
                    onClick={handleRandomSeed}
                    title="Random Seed"
                    className="p-2 text-zinc-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                    <span>Render Distance</span>
                  </span>
                  <span className="font-mono tabular-nums text-zinc-200">{renderDistance} chunks</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={renderDistance}
                  onChange={(e) => handleRenderDistChange(Number(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              {/* Performance Profile */}
              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-amber-400" />
                    <span>Resource Profile</span>
                  </span>
                  <span className="font-mono text-zinc-400">
                    DPR {QUALITY_PRESETS[qualityPreset].dprCap}x &middot;{' '}
                    {QUALITY_PRESETS[qualityPreset].computeAO ? 'AO On' : 'AO Off'} &middot;{' '}
                    {QUALITY_PRESETS[qualityPreset].meshBudgetMs}ms budget
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['eco', 'balanced', 'high'] as const).map((preset) => {
                    const active = qualityPreset === preset;
                    return (
                      <button
                        key={preset}
                        onClick={() => handleQualityPresetChange(preset)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-white/10'
                        }`}
                      >
                        {QUALITY_PRESETS[preset].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Time of Day */}
              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Atmosphere ({telemetry.timeOfDayLabel})</span>
                  </span>
                  <button
                    onClick={handleToggleAutoCycle}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                      autoCycleTime
                        ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                        : 'bg-white/5 text-zinc-400 border border-white/10'
                    }`}
                  >
                    {autoCycleTime ? 'Auto Cycle: On' : 'Auto Cycle: Off'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(['dawn', 'noon', 'sunset', 'night'] as const).map((preset) => (
                    <button
                      key={preset}
                      onClick={() => handleTimePreset(preset)}
                      className="px-3 py-2 text-xs font-medium capitalize text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-white/10 rounded-lg transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Controls Reference */}
            <div className="border-t border-white/10 pt-3.5 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-xs text-zinc-300">
              <div><span className="font-mono text-zinc-100">WASD</span> Move</div>
              <div><span className="font-mono text-zinc-100">LMB / Q</span> Mine / Break</div>
              <div><span className="font-mono text-zinc-100">RMB / E</span> Place Block</div>
              <div><span className="font-mono text-zinc-100">N</span> World Builder</div>
              <div><span className="font-mono text-zinc-100">G</span> Assets Library</div>
              <div><span className="font-mono text-zinc-100">B / F</span> Brush / Flight</div>
            </div>

            {/* Footer Tools: World Builder, Assets, Windows Offline Install, Native C++ ZIP */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowWorldBuilder(true)}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-200 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 rounded-lg transition-colors"
                >
                  <Globe2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>World Builder ({worldConfig.groundDepth}m)</span>
                </button>
                <button
                  onClick={() => setShowAssetsLibrary(true)}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors"
                >
                  <Box className="w-3.5 h-3.5 text-amber-400" />
                  <span>Assets Library</span>
                </button>
                <button
                  onClick={() => setShowCppSource(true)}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors"
                >
                  <Code2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Windows C++ Build</span>
                </button>
              </div>
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* World Builder & Ground Depth Modal */}
      <WorldBuilderModal
        open={showWorldBuilder}
        config={worldConfig}
        hotbarIcons={hotbarIcons}
        onClose={() => setShowWorldBuilder(false)}
        onApplyConfig={handleApplyWorldConfig}
      />

      {/* In-Game Assets Library Modal */}
      <AssetsLibraryModal
        open={showAssetsLibrary}
        gameMode={gameMode}
        hotbarIcons={hotbarIcons}
        tileDataUrls={tileDataUrls}
        atlasDataUrl={atlasDataUrl}
        inventory={inventory}
        activeSlotIndex={selectedSlot}
        onClose={() => setShowAssetsLibrary(false)}
        onEquipBlock={handleEquipFromLibrary}
        onSpawnPrefab={handleSpawnPrefab}
        onSwitchToCreative={() => handleModeChange('creative')}
      />

      {/* Native C++17 / OpenGL 3.3 Source & Windows Offline Bundle Modal */}
      <CppSourceModal open={showCppSource} onClose={() => setShowCppSource(false)} />
    </main>
  );
}
