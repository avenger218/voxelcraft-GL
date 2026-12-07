import { useMemo, useState } from 'react';
import { Box, Check, Download, Grid, Layers, Search, Sparkles, X } from 'lucide-react';
import { BLOCK_DEFS, BlockCategory, BlockId, PLACEABLE_BLOCKS } from '../engine/blocks';
import { PREFAB_ASSETS, PrefabAsset } from '../engine/prefabs';
import { GameMode } from '../engine/renderer';

type LibraryTab = 'blocks' | 'prefabs' | 'atlas';

interface AssetsLibraryModalProps {
  open: boolean;
  gameMode: GameMode;
  hotbarIcons: Record<number, string>;
  tileDataUrls: Record<number, string>;
  atlasDataUrl: string;
  inventory: Record<number, number>;
  activeSlotIndex: number;
  onClose: () => void;
  onEquipBlock: (blockId: BlockId) => void;
  onSpawnPrefab: (prefab: PrefabAsset) => void;
  onSwitchToCreative: () => void;
}

export function AssetsLibraryModal({
  open,
  gameMode,
  hotbarIcons,
  tileDataUrls,
  atlasDataUrl,
  inventory,
  activeSlotIndex,
  onClose,
  onEquipBlock,
  onSpawnPrefab,
  onSwitchToCreative,
}: AssetsLibraryModalProps) {
  const [tab, setTab] = useState<LibraryTab>('blocks');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | BlockCategory>('All');
  const [justEquipped, setJustEquipped] = useState<BlockId | null>(null);
  const [justSpawned, setJustSpawned] = useState<string | null>(null);

  const filteredBlocks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PLACEABLE_BLOCKS.filter((id) => {
      const def = BLOCK_DEFS[id];
      if (category !== 'All' && def.category !== category) return false;
      if (q && !def.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [search, category]);

  if (!open) return null;

  const handleEquip = (id: BlockId) => {
    onEquipBlock(id);
    setJustEquipped(id);
    setTimeout(() => setJustEquipped(null), 900);
  };

  const handleSpawn = (prefab: PrefabAsset) => {
    onSpawnPrefab(prefab);
    setJustSpawned(prefab.id);
    setTimeout(() => setJustSpawned(null), 1200);
  };

  const handleDownloadAtlas = () => {
    if (!atlasDataUrl) return;
    const a = document.createElement('a');
    a.href = atlasDataUrl;
    a.download = 'voxelcraft_texture_atlas.png';
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 md:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="In-Game Assets Library"
    >
      <div className="flex flex-col w-full max-w-5xl h-[82vh] bg-zinc-900 border border-white/10 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-zinc-950/60 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Box className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-100 truncate">
                In-Game Assets Library
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Equip voxel materials to Slot {activeSlotIndex + 1}, spawn prefab structures, or export the procedural atlas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1 p-1 bg-zinc-950 border border-white/10 rounded-lg">
              {([
                { id: 'blocks', label: 'Blocks', icon: Grid },
                { id: 'prefabs', label: 'Prefabs', icon: Layers },
                { id: 'atlas', label: 'Texture Atlas', icon: Sparkles },
              ] as const).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-amber-400 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-white/10 rounded-lg transition-colors"
              aria-label="Close assets library"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Tabs */}
        <div className="flex sm:hidden items-center gap-1 px-4 py-2 border-b border-white/10 bg-zinc-950/40">
          {(['blocks', 'prefabs', 'atlas'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-1.5 text-xs font-medium capitalize rounded-md ${
                tab === t ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Tab 1: Blocks Catalog */}
        {tab === 'blocks' && (
          <div className="flex-1 flex flex-col min-h-0 bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-white/10 bg-zinc-900/40">
              <div className="relative flex-1 min-w-48 max-w-xs">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search blocks..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs text-zinc-100 bg-zinc-900 border border-white/10 rounded-lg focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-zinc-900 border border-white/10 rounded-lg">
                {(['All', 'Natural', 'Building', 'Glass & Light'] as const).map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategory(cat)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      category === cat
                        ? 'bg-white/15 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto code-scroll p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 content-start">
              {filteredBlocks.map((id) => {
                const def = BLOCK_DEFS[id];
                const stock = inventory[id] ?? 0;
                const equipped = justEquipped === id;
                const canEquip = gameMode === 'creative' || stock > 0;
                return (
                  <div
                    key={id}
                    className="flex flex-col justify-between gap-3 p-4 rounded-xl bg-zinc-900/80 border border-white/10"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-lg bg-zinc-950 border border-white/10 flex items-center justify-center shrink-0">
                        {hotbarIcons[id] && (
                          <img
                            src={hotbarIcons[id]}
                            alt={def.name}
                            className="w-10 h-10"
                            style={{ imageRendering: 'pixelated' }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-zinc-100 truncate">
                          {def.name}
                        </div>
                        <div className="text-xs text-zinc-400 mt-0.5 flex items-center gap-1.5">
                          <span>{def.category}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums">
                            {def.hardness}s break
                          </span>
                        </div>
                        <div className="text-xs font-mono tabular-nums mt-1 text-amber-300">
                          {gameMode === 'creative' ? 'Unlimited' : `${stock} in inventory`}
                        </div>
                      </div>
                    </div>

                    {/* Face Swatches + Equip Action */}
                    <div className="flex items-center justify-between pt-2.5 border-t border-white/10 gap-2">
                      <div className="flex items-center gap-1.5">
                        {[
                          { label: 'T', idx: def.tileTop },
                          { label: 'S', idx: def.tileSide },
                          { label: 'B', idx: def.tileBottom },
                        ].map((face) => (
                          <div
                            key={face.label}
                            title={`${face.label === 'T' ? 'Top' : face.label === 'S' ? 'Side' : 'Bottom'} texture`}
                            className="w-6 h-6 rounded border border-white/15 overflow-hidden bg-zinc-950"
                          >
                            {tileDataUrls[face.idx] && (
                              <img
                                src={tileDataUrls[face.idx]}
                                alt=""
                                className="w-full h-full"
                                style={{ imageRendering: 'pixelated' }}
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      <button
                        onClick={() => handleEquip(id)}
                        disabled={!canEquip}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                          equipped
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : canEquip
                              ? 'bg-white/10 hover:bg-white/15 text-zinc-100'
                              : 'bg-white/5 text-zinc-500 cursor-not-allowed'
                        }`}
                      >
                        {equipped && <Check className="w-3.5 h-3.5" />}
                        <span>{equipped ? `Slot ${activeSlotIndex + 1}` : 'Equip'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 2: Prefab Structures */}
        {tab === 'prefabs' && (
          <div className="flex-1 overflow-y-auto code-scroll bg-zinc-950 p-5 space-y-4">
            {gameMode === 'survival' && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200">
                <span>
                  Prefab structure spawning is available in Creative Mode so Survival resources stay balanced.
                </span>
                <button
                  onClick={onSwitchToCreative}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold hover:bg-amber-300 transition-colors whitespace-nowrap"
                >
                  Switch to Creative
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {PREFAB_ASSETS.map((prefab) => {
                const spawned = justSpawned === prefab.id;
                return (
                  <div
                    key={prefab.id}
                    className="flex flex-col justify-between gap-4 p-5 rounded-xl bg-zinc-900 border border-white/10"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-zinc-100">{prefab.name}</h3>
                        <span className="text-xs font-mono text-zinc-400 tabular-nums">
                          {prefab.dimensions}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-400">
                        {prefab.category} &middot; {prefab.blocks.length} blocks
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed pt-1">
                        {prefab.description}
                      </p>
                    </div>

                    <button
                      onClick={() => handleSpawn(prefab)}
                      disabled={gameMode !== 'creative'}
                      className={`w-full py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                        spawned
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : gameMode === 'creative'
                            ? 'bg-amber-400 hover:bg-amber-300 text-zinc-950'
                            : 'bg-white/5 text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      {spawned ? 'Placed Ahead of Player' : 'Spawn Structure Ahead'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Procedural Texture Atlas */}
        {tab === 'atlas' && (
          <div className="flex-1 overflow-y-auto code-scroll bg-zinc-950 p-6 flex flex-col md:flex-row items-center gap-8">
            <div className="p-4 rounded-xl bg-zinc-900 border border-white/10 shrink-0">
              {atlasDataUrl && (
                <img
                  src={atlasDataUrl}
                  alt="Procedural 256x256 Voxel Texture Atlas"
                  className="w-64 h-64 sm:w-72 sm:h-72 border border-white/10"
                  style={{ imageRendering: 'pixelated' }}
                />
              )}
            </div>
            <div className="space-y-4 max-w-md">
              <h3 className="text-lg font-semibold text-zinc-100">
                256 &times; 256 Procedural Texture Atlas
              </h3>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Generated deterministically at startup into a single 16 &times; 16 tile GPU atlas with mipmapping and nearest-neighbor filtering—zero external image downloads required for offline Windows play.
              </p>
              <button
                onClick={handleDownloadAtlas}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export Atlas PNG</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
