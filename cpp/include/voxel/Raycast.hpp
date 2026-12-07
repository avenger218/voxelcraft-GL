#pragma once
#include "Block.hpp"
#include <cmath>
#include <functional>
#include <limits>
#include <optional>

namespace voxel {

struct RaycastHit {
  int bx, by, bz;
  int nx, ny, nz;
  BlockId block;
  float distance;
};

// Amanatides-Woo 3D DDA voxel traversal
inline std::optional<RaycastHit> raycastVoxel(
    float ox, float oy, float oz,
    float dx, float dy, float dz,
    float maxDist,
    const std::function<BlockId(int, int, int)>& getBlock) {
  float len = std::sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-6f) return std::nullopt;
  dx /= len; dy /= len; dz /= len;

  int bx = static_cast<int>(std::floor(ox));
  int by = static_cast<int>(std::floor(oy));
  int bz = static_cast<int>(std::floor(oz));

  int stepX = dx >= 0 ? 1 : -1;
  int stepY = dy >= 0 ? 1 : -1;
  int stepZ = dz >= 0 ? 1 : -1;

  constexpr float INF = std::numeric_limits<float>::max();
  float tDeltaX = dx != 0.0f ? std::abs(1.0f / dx) : INF;
  float tDeltaY = dy != 0.0f ? std::abs(1.0f / dy) : INF;
  float tDeltaZ = dz != 0.0f ? std::abs(1.0f / dz) : INF;

  float tMaxX = dx > 0 ? (bx + 1 - ox) * tDeltaX : (dx < 0 ? (ox - bx) * tDeltaX : INF);
  float tMaxY = dy > 0 ? (by + 1 - oy) * tDeltaY : (dy < 0 ? (oy - by) * tDeltaY : INF);
  float tMaxZ = dz > 0 ? (bz + 1 - oz) * tDeltaZ : (dz < 0 ? (oz - bz) * tDeltaZ : INF);

  int nx = 0, ny = 0, nz = 0;
  float dist = 0.0f;

  for (int i = 0; i < 128; ++i) {
    BlockId b = getBlock(bx, by, bz);
    if (b != BlockId::Air && b != BlockId::Water) {
      return RaycastHit{bx, by, bz, nx, ny, nz, b, dist};
    }
    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        dist = tMaxX;
        if (dist > maxDist) break;
        bx += stepX; tMaxX += tDeltaX;
        nx = -stepX; ny = 0; nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDist) break;
        bz += stepZ; tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        dist = tMaxY;
        if (dist > maxDist) break;
        by += stepY; tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        dist = tMaxZ;
        if (dist > maxDist) break;
        bz += stepZ; tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    }
  }
  return std::nullopt;
}

} // namespace voxel
