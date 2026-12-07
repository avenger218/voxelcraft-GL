#pragma once
#include <cstdint>

namespace voxel {

enum class BlockId : uint8_t {
  Air = 0,
  Grass = 1,
  Dirt = 2,
  Stone = 3,
  Cobblestone = 4,
  OakLog = 5,
  OakPlanks = 6,
  OakLeaves = 7,
  Sand = 8,
  Glass = 9,
  Brick = 10,
  Glowstone = 11,
  Water = 12,
  Bedrock = 13
};

struct BlockMetadata {
  bool solid;
  bool transparent;
  uint8_t tileTop;
  uint8_t tileBottom;
  uint8_t tileSide;
  float emissive;
};

inline constexpr BlockMetadata getBlockMeta(BlockId id) {
  switch (id) {
    case BlockId::Grass:       return {true,  false, 0,  2,  1,  0.0f};
    case BlockId::Dirt:        return {true,  false, 2,  2,  2,  0.0f};
    case BlockId::Stone:       return {true,  false, 3,  3,  3,  0.0f};
    case BlockId::Cobblestone: return {true,  false, 4,  4,  4,  0.0f};
    case BlockId::OakLog:      return {true,  false, 5,  5,  6,  0.0f};
    case BlockId::OakPlanks:   return {true,  false, 7,  7,  7,  0.0f};
    case BlockId::OakLeaves:   return {true,  true,  8,  8,  8,  0.0f};
    case BlockId::Sand:        return {true,  false, 9,  9,  9,  0.0f};
    case BlockId::Glass:       return {true,  true,  10, 10, 10, 0.0f};
    case BlockId::Brick:       return {true,  false, 11, 11, 11, 0.0f};
    case BlockId::Glowstone:   return {true,  false, 12, 12, 12, 0.9f};
    case BlockId::Water:       return {false, true,  13, 13, 13, 0.0f};
    case BlockId::Bedrock:     return {true,  false, 14, 14, 14, 0.0f};
    default:                   return {false, true,  0,  0,  0,  0.0f};
  }
}

} // namespace voxel
