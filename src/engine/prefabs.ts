import { BlockId } from './blocks';

export interface PrefabBlock {
  dx: number;
  dy: number;
  dz: number;
  block: BlockId;
}

export interface PrefabAsset {
  id: string;
  name: string;
  category: 'Shelter' | 'Tower' | 'Garden' | 'Infrastructure';
  dimensions: string;
  description: string;
  blocks: PrefabBlock[];
}

function buildOakCabin(): PrefabBlock[] {
  const b: PrefabBlock[] = [];
  const W = 5;
  const D = 5;
  const H = 4;

  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      // Cobblestone foundation
      b.push({ dx: x, dy: 0, dz: z, block: BlockId.COBBLESTONE });

      const isEdge = x === 0 || x === W - 1 || z === 0 || z === D - 1;
      const isCorner = (x === 0 || x === W - 1) && (z === 0 || z === D - 1);

      for (let y = 1; y <= H; y++) {
        if (y === H) {
          // Roof planks + glowstone chandelier inside
          b.push({ dx: x, dy: y, dz: z, block: BlockId.OAK_PLANKS });
        } else if (isEdge) {
          // Doorway on front center
          if (z === 0 && x === 2 && (y === 1 || y === 2)) continue;
          if (isCorner) {
            b.push({ dx: x, dy: y, dz: z, block: BlockId.OAK_LOG });
          } else if (y === 2 && (x === 2 || z === 2)) {
            b.push({ dx: x, dy: y, dz: z, block: BlockId.GLASS });
          } else {
            b.push({ dx: x, dy: y, dz: z, block: BlockId.OAK_PLANKS });
          }
        }
      }
    }
  }
  b.push({ dx: 2, dy: H - 1, dz: 2, block: BlockId.GLOWSTONE });
  return b;
}

function buildWatchtower(): PrefabBlock[] {
  const b: PrefabBlock[] = [];
  const W = 4;
  const H = 8;

  for (let y = 0; y <= H; y++) {
    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        const isEdge = x === 0 || x === W - 1 || z === 0 || z === W - 1;
        const isCorner = (x === 0 || x === W - 1) && (z === 0 || z === W - 1);

        if (y === 0 || y === H - 1) {
          b.push({ dx: x, dy: y, dz: z, block: BlockId.COBBLESTONE });
        } else if (y === H) {
          if (isCorner) {
            b.push({ dx: x, dy: y, dz: z, block: BlockId.COBBLESTONE });
          }
        } else if (isEdge) {
          if (z === 0 && x === 1 && (y === 1 || y === 2)) continue;
          if (y === 4 && !isCorner) {
            b.push({ dx: x, dy: y, dz: z, block: BlockId.GLASS });
          } else {
            b.push({ dx: x, dy: y, dz: z, block: y % 2 === 0 ? BlockId.COBBLESTONE : BlockId.STONE });
          }
        }
      }
    }
  }
  b.push({ dx: 1, dy: H, dz: 1, block: BlockId.GLOWSTONE });
  return b;
}

function buildGreenhouse(): PrefabBlock[] {
  const b: PrefabBlock[] = [];
  const W = 5;
  const D = 5;

  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const isEdge = x === 0 || x === W - 1 || z === 0 || z === D - 1;
      const isCorner = (x === 0 || x === W - 1) && (z === 0 || z === D - 1);

      b.push({ dx: x, dy: 0, dz: z, block: isEdge ? BlockId.OAK_LOG : BlockId.GRASS });
      if (isEdge) {
        if (z === 0 && x === 2) continue;
        b.push({ dx: x, dy: 1, dz: z, block: isCorner ? BlockId.OAK_LOG : BlockId.GLASS });
        b.push({ dx: x, dy: 2, dz: z, block: isCorner ? BlockId.OAK_LOG : BlockId.GLASS });
      }
      b.push({ dx: x, dy: 3, dz: z, block: BlockId.GLASS });
    }
  }
  b.push({ dx: 2, dy: 1, dz: 2, block: BlockId.OAK_LOG });
  b.push({ dx: 2, dy: 2, dz: 2, block: BlockId.OAK_LEAVES });
  return b;
}

function buildArchBridge(): PrefabBlock[] {
  const b: PrefabBlock[] = [];
  for (let x = 0; x < 9; x++) {
    const archY = x === 0 || x === 8 ? 0 : x === 1 || x === 7 ? 1 : 2;
    for (let z = 0; z < 3; z++) {
      b.push({ dx: x, dy: archY, dz: z, block: z === 1 ? BlockId.OAK_PLANKS : BlockId.COBBLESTONE });
      if (z === 0 || z === 2) {
        if (x === 0 || x === 4 || x === 8) {
          b.push({ dx: x, dy: archY + 1, dz: z, block: BlockId.STONE });
        }
      }
    }
  }
  b.push({ dx: 4, dy: 4, dz: 0, block: BlockId.GLOWSTONE });
  b.push({ dx: 4, dy: 4, dz: 2, block: BlockId.GLOWSTONE });
  return b;
}

export const PREFAB_ASSETS: PrefabAsset[] = [
  {
    id: 'oak-cabin',
    name: 'Oak Cabin',
    category: 'Shelter',
    dimensions: '5 x 5 x 5',
    description: 'Cozy oak plank cabin with cobblestone foundation, log corners, glass windows, and interior glowstone lamp.',
    blocks: buildOakCabin(),
  },
  {
    id: 'stone-watchtower',
    name: 'Stone Watchtower',
    category: 'Tower',
    dimensions: '4 x 9 x 4',
    description: 'Fortified cobblestone and stone lookout tower topped with crenellations and a glowstone beacon.',
    blocks: buildWatchtower(),
  },
  {
    id: 'glass-greenhouse',
    name: 'Glass Conservatory',
    category: 'Garden',
    dimensions: '5 x 4 x 5',
    description: 'Sunlit glass enclosure framed with oak logs and a living sapling centerpiece.',
    blocks: buildGreenhouse(),
  },
  {
    id: 'arch-bridge',
    name: 'Cobble Arch Bridge',
    category: 'Infrastructure',
    dimensions: '9 x 5 x 3',
    description: 'Spanned timber-and-cobblestone footbridge lit by dual glowstone lanterns.',
    blocks: buildArchBridge(),
  },
];
