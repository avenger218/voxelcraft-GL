import { useEffect, useState } from 'react';
import { Globe2, Layers, RefreshCw, Shield, Trees, Waves, X } from 'lucide-react';
import { BLOCK_DEFS, BlockId, PLACEABLE_BLOCKS } from '../engine/blocks';
import {
  WORLD_PRESETS,
  WorldGenConfig,
  WorldStyle,
  computeSeaLevel,
  computeWorldHeight,
} from '../engine/world';

interface WorldBuilderModalProps {
  open: boolean;
  config: WorldGenConfig;
  hotbarIcons: Record<number, string>;
  onClose: () => void;
  onApplyConfig: (nextConfig: WorldGenConfig) => void;
}

const STYLE_OPTIONS: { id: WorldStyle; label: string }[] = [
  { id: 'biomes', label: 'Natural Biomes' },
  { id: 'superflat', label: 'Superflat' },
  { id: 'mountains', label: 'Mountain Spires' },
  { id: 'islands', label: 'Archipelago' },
  { id: 'canyon', label: 'Terraced Canyon' },
];

const QUICK_DEPTHS = [16, 32, 64, 100, 150, 200];

const MATERIAL_CHOICES: BlockId[] = PLACEABLE_BLOCKS.filter(
  (b) => b !== BlockId.OAK_LEAVES && b !== BlockId.GLASS,
);

export function WorldBuilderModal({
  open,
  config,
  hotbarIcons,
  onClose,
  onApplyConfig,
}: WorldBuilderModalProps) {
  const [draft, setDraft] = useState<WorldGenConfig>(config);
  const [activeLayerTarget, setActiveLayerTarget] = useState<'surface' | 'subsoil' | 'deep'>('deep');

  useEffect(() => {
    if (open) {
      setDraft(config);
    }
  }, [open, config]);

  if (!open) return null;

  const worldHeight = computeWorldHeight(draft);
  const seaLevel = computeSeaLevel(draft, worldHeight);
  const bedrockBlocks = draft.bedrockFloor ? 1 : 0;
  const subsoilBlocks = Math.min(draft.topsoilDepth, Math.max(0, draft.groundDepth - bedrockBlocks - 1));
  const deepBlocks = Math.max(0, draft.groundDepth - bedrockBlocks - subsoilBlocks - 1);
  const skyHeadroom = Math.max(16, worldHeight - draft.groundDepth);

  // Proportional bar heights for visual cross-section
  const totalPreview = Math.max(1, draft.groundDepth + Math.min(48, skyHeadroom));
  const deepPct = (deepBlocks / totalPreview) * 100;
  const subsoilPct = (subsoilBlocks / totalPreview) * 100;
  const surfacePct = (1 / totalPreview) * 100;
  const skyPct = (Math.min(48, skyHeadroom) / totalPreview) * 100;

  const applyPreset = (presetId: string) => {
    const preset = WORLD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => ({
      ...preset.config,
      seed: prev.seed,
    }));
  };

  const selectedMaterialId =
    activeLayerTarget === 'surface'
      ? draft.surfaceBlock
      : activeLayerTarget === 'subsoil'
        ? draft.subsoilBlock
        : draft.deepBlock;

  const handleMaterialPick = (id: BlockId) => {
    setDraft((prev) => {
      if (activeLayerTarget === 'surface') return { ...prev, surfaceBlock: id };
      if (activeLayerTarget === 'subsoil') return { ...prev, subsoilBlock: id };
      return { ...prev, deepBlock: id };
    });
  };

  const handleGenerate = () => {
    onApplyConfig(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="World Builder and Ground Depth Configurator"
    >
      <div className="flex flex-col w-full max-w-5xl max-h-[90vh] bg-zinc-900 border border-white/10 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-zinc-950/70 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Globe2 className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-100 truncate">
                World Builder &amp; Ground Depth Strata
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Customize underground depth (up to 200 blocks), block strata, landforms, caves, and water level
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-white/10 rounded-lg transition-colors shrink-0"
            aria-label="Close world builder"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto code-scroll">
          {/* Left Column: Presets + Strata Cross-Section Preview */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-white/10 bg-zinc-950/40 p-4 space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-medium text-zinc-300">World Archetypes</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                {WORLD_PRESETS.map((preset) => {
                  const isMatch =
                    draft.style === preset.config.style &&
                    draft.groundDepth === preset.config.groundDepth &&
                    draft.hillAmplitude === preset.config.hillAmplitude;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => applyPreset(preset.id)}
                      className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                        isMatch
                          ? 'bg-amber-400/15 border-amber-400/45 text-zinc-100'
                          : 'bg-zinc-900/90 hover:bg-zinc-800 border-white/10 text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{preset.name}</span>
                        <span className="text-[11px] font-mono tabular-nums text-amber-300">
                          {preset.config.groundDepth}m base
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{preset.subtitle}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Vertical Strata Diagram */}
            <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-white/10 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                  Strata Cross-Section
                </span>
                <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                  Max Height {worldHeight}m
                </span>
              </div>

              <div className="flex gap-3 items-stretch h-48">
                {/* Stacked vertical bar */}
                <div className="w-14 rounded-lg overflow-hidden border border-white/15 flex flex-col bg-zinc-900 shrink-0">
                  <div
                    style={{ height: `${Math.max(12, skyPct)}%` }}
                    className="bg-sky-900/40 border-b border-sky-400/20 flex items-center justify-center text-[10px] font-mono text-sky-300/80"
                    title="Build headroom above surface"
                  >
                    Air
                  </div>
                  <div
                    style={{
                      height: `${Math.max(4, surfacePct)}%`,
                      backgroundColor: `rgb(${BLOCK_DEFS[draft.surfaceBlock].particleColor.map((c) => Math.round(c * 255)).join(',')})`,
                    }}
                    title={BLOCK_DEFS[draft.surfaceBlock].name}
                  />
                  {subsoilBlocks > 0 && (
                    <div
                      style={{
                        height: `${Math.max(5, subsoilPct)}%`,
                        backgroundColor: `rgb(${BLOCK_DEFS[draft.subsoilBlock].particleColor.map((c) => Math.round(c * 255)).join(',')})`,
                      }}
                      title={BLOCK_DEFS[draft.subsoilBlock].name}
                    />
                  )}
                  <div
                    style={{
                      height: `${Math.max(18, deepPct)}%`,
                      backgroundColor: `rgb(${BLOCK_DEFS[draft.deepBlock].particleColor.map((c) => Math.round(c * 255)).join(',')})`,
                    }}
                    className="flex-1 flex items-center justify-center text-[10px] font-mono font-semibold text-white/90 drop-shadow"
                    title={BLOCK_DEFS[draft.deepBlock].name}
                  >
                    {deepBlocks}m
                  </div>
                  {draft.bedrockFloor && (
                    <div className="h-2 bg-zinc-800 border-t border-white/20" title="Bedrock Y=0" />
                  )}
                </div>

                {/* Legend rows */}
                <div className="flex-1 flex flex-col justify-between text-[11px] font-mono tabular-nums py-0.5">
                  <div className="flex items-center justify-between text-sky-300">
                    <span>Build Ceiling</span>
                    <span>Y = {worldHeight}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-200">
                    <span>Surface ({BLOCK_DEFS[draft.surfaceBlock].name})</span>
                    <span>Y = {draft.groundDepth}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Subsoil ({BLOCK_DEFS[draft.subsoilBlock].name})</span>
                    <span>{subsoilBlocks} blocks</span>
                  </div>
                  <div className="flex items-center justify-between text-amber-300 font-semibold">
                    <span>Deep ({BLOCK_DEFS[draft.deepBlock].name})</span>
                    <span>{deepBlocks} blocks</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-400">
                    <span>Water Table</span>
                    <span>{seaLevel > 0 ? `Y = ${seaLevel}` : 'Disabled'}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-500">
                    <span>Floor</span>
                    <span>{draft.bedrockFloor ? 'Y = 0 Bedrock' : 'Breakable Bottom'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Sliders & Material Pickers */}
          <div className="lg:col-span-7 p-4 sm:p-5 space-y-5">
            {/* Ground Depth Control (Featured) */}
            <div className="p-4 rounded-xl bg-zinc-950/60 border border-amber-400/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Ground Depth (Base Strata)</div>
                  <div className="text-[11px] text-zinc-400">
                    Set exact solid block thickness from bedrock up to surface level
                  </div>
                </div>
                <div className="text-sm font-mono font-bold tabular-nums text-amber-300">
                  {draft.groundDepth} blocks
                </div>
              </div>
              <input
                type="range"
                min={4}
                max={200}
                step={1}
                value={draft.groundDepth}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, groundDepth: Number(e.target.value) }))
                }
                className="w-full accent-amber-400 cursor-pointer"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_DEPTHS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDraft((prev) => ({ ...prev, groundDepth: d }))}
                    className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors ${
                      draft.groundDepth === d
                        ? 'bg-amber-400 text-zinc-950 border-amber-400 font-semibold'
                        : 'bg-zinc-900 text-zinc-300 border-white/10 hover:bg-zinc-800'
                    }`}
                  >
                    {d}m
                  </button>
                ))}
              </div>
            </div>

            {/* Landform & Seed */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Landform Style</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          style: opt.id,
                          hillAmplitude: opt.id === 'superflat' ? 0 : Math.max(12, prev.hillAmplitude),
                        }))
                      }
                      className={`px-2.5 py-1.5 text-xs rounded-lg border text-left transition-colors ${
                        draft.style === opt.id
                          ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                          : 'bg-zinc-950/60 border-white/10 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="wb-seed" className="text-xs font-medium text-zinc-300">
                  World Seed
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="wb-seed"
                    type="number"
                    value={draft.seed}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        seed: Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : 4219,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-zinc-950 border border-white/10 rounded-lg focus:outline-none focus:border-amber-400"
                  />
                  <button
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        seed: Math.floor(Math.random() * 900000) + 10000,
                      }))
                    }
                    className="p-2 text-zinc-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors"
                    title="Randomize Seed"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Bedrock Floor Toggle */}
                <button
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, bedrockFloor: !prev.bedrockFloor }))
                  }
                  className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg border transition-colors ${
                    draft.bedrockFloor
                      ? 'bg-zinc-800 border-white/15 text-zinc-100'
                      : 'bg-zinc-950/60 border-white/10 text-zinc-400'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-amber-400" />
                    <span>Indestructible Bedrock (Y=0)</span>
                  </span>
                  <span className="font-mono text-[11px]">
                    {draft.bedrockFloor ? 'On' : 'Off'}
                  </span>
                </button>
              </div>
            </div>

            {/* Sliders Grid: Topsoil, Relief, Caves, Trees */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Subsoil Thickness</span>
                  <span className="font-mono tabular-nums text-zinc-200">{draft.topsoilDepth} blocks</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  value={draft.topsoilDepth}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, topsoilDepth: Number(e.target.value) }))
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Hill &amp; Mountain Relief</span>
                  <span className="font-mono tabular-nums text-zinc-200">{draft.hillAmplitude} blocks</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={64}
                  value={draft.hillAmplitude}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      hillAmplitude: Number(e.target.value),
                      style: Number(e.target.value) === 0 ? 'superflat' : prev.style === 'superflat' ? 'biomes' : prev.style,
                    }))
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Underground Caves</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {Math.round(draft.caveDensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(draft.caveDensity * 100)}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, caveDensity: Number(e.target.value) / 100 }))
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <Trees className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Forest Density</span>
                  </span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {Math.round(draft.treeDensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(draft.treeDensity * 100)}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, treeDensity: Number(e.target.value) / 100 }))
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Water Controls */}
            <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                onClick={() =>
                  setDraft((prev) => ({ ...prev, waterEnabled: !prev.waterEnabled }))
                }
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                  draft.waterEnabled
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                    : 'bg-zinc-900 border-white/10 text-zinc-400'
                }`}
              >
                <Waves className="w-3.5 h-3.5" />
                <span>Lakes &amp; Oceans: {draft.waterEnabled ? 'On' : 'Off'}</span>
              </button>

              {draft.waterEnabled && (
                <div className="flex-1 flex items-center gap-3">
                  <span className="text-xs text-zinc-400 whitespace-nowrap">Sea Offset</span>
                  <input
                    type="range"
                    min={-12}
                    max={16}
                    value={draft.seaLevelOffset}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, seaLevelOffset: Number(e.target.value) }))
                    }
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                  <span className="text-xs font-mono tabular-nums text-sky-300 w-16 text-right">
                    Y = {seaLevel}
                  </span>
                </div>
              )}
            </div>

            {/* Strata Material Customization */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">Strata Layer Materials</span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'surface', label: 'Surface', block: draft.surfaceBlock },
                      { id: 'subsoil', label: 'Subsoil', block: draft.subsoilBlock },
                      { id: 'deep', label: 'Deep Ground', block: draft.deepBlock },
                    ] as const
                  ).map((layer) => (
                    <button
                      key={layer.id}
                      onClick={() => setActiveLayerTarget(layer.id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors ${
                        activeLayerTarget === layer.id
                          ? 'bg-amber-400/20 border-amber-400/45 text-amber-200'
                          : 'bg-zinc-950/60 border-white/10 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      {hotbarIcons[layer.block] && (
                        <img
                          src={hotbarIcons[layer.block]}
                          alt={BLOCK_DEFS[layer.block].name}
                          className="w-4 h-4"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      )}
                      <span>{layer.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                {MATERIAL_CHOICES.map((blockId) => {
                  const def = BLOCK_DEFS[blockId];
                  const active = selectedMaterialId === blockId;
                  return (
                    <button
                      key={blockId}
                      onClick={() => handleMaterialPick(blockId)}
                      title={def.name}
                      className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-colors ${
                        active
                          ? 'bg-amber-400/20 border-amber-400 text-zinc-100'
                          : 'bg-zinc-950/60 border-white/10 text-zinc-400 hover:bg-zinc-800'
                      }`}
                    >
                      {hotbarIcons[blockId] && (
                        <img
                          src={hotbarIcons[blockId]}
                          alt={def.name}
                          className="w-7 h-7"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      )}
                      <span className="text-[10px] truncate w-full text-center">{def.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/10 bg-zinc-950/70 gap-3">
          <div className="text-xs font-mono tabular-nums text-zinc-400">
            Ground {draft.groundDepth}m &middot; Ceiling {worldHeight}m &middot;{' '}
            {Math.ceil(worldHeight / 16)} sections/chunk
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleGenerate}
              className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors shadow-sm"
            >
              Generate Custom World
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
