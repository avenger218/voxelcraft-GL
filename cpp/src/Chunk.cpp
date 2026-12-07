#include "voxel/Chunk.hpp"
#include <glad/glad.h>
#include <algorithm>
#include <cstddef>

namespace voxel {

namespace {

inline uint8_t aoLevel(int s1, int s2, int diag) {
  return static_cast<uint8_t>((s1 && s2) ? 0 : 3 - (s1 + s2 + diag));
}

inline int isOccluding(BlockId id) {
  if (id == BlockId::Air) return 0;
  const auto meta = getBlockMeta(id);
  return (meta.solid && !meta.transparent) ? 1 : 0;
}

inline BlockId fastLookup(const Chunk& self, const ChunkNeighbors& n, int lx, int y, int lz) {
  if (y < 0 || y >= self.height()) return BlockId::Air;
  if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
    return self.getLocal(lx, y, lz);
  }
  const Chunk* target = &self;
  int tx = lx, tz = lz;
  if (lx < 0) { target = n.negX; tx += CHUNK_SIZE; }
  else if (lx >= CHUNK_SIZE) { target = n.posX; tx -= CHUNK_SIZE; }
  if (!target) return BlockId::Air;

  if (lz < 0) {
    if (lx < 0 || lx >= CHUNK_SIZE) return BlockId::Air;
    target = n.negZ; tz += CHUNK_SIZE;
  } else if (lz >= CHUNK_SIZE) {
    if (lx < 0 || lx >= CHUNK_SIZE) return BlockId::Air;
    target = n.posZ; tz -= CHUNK_SIZE;
  }
  return target ? target->getLocal(tx, y, tz) : BlockId::Air;
}

inline bool shouldEmitFace(BlockId block, BlockId neighbor) {
  if (block == BlockId::Air) return false;
  if (block == BlockId::Water) {
    return !(neighbor == BlockId::Water || (neighbor != BlockId::Air && !getBlockMeta(neighbor).transparent));
  }
  if (neighbor != BlockId::Air) {
    if (!getBlockMeta(neighbor).transparent) return false;
    if (neighbor == block && block == BlockId::Glass) return false;
  }
  return true;
}

inline int32_t packKey(BlockId b, uint8_t ao0, uint8_t ao1, uint8_t ao2, uint8_t ao3) {
  return static_cast<int32_t>(b) | (ao0 << 6) | (ao1 << 8) | (ao2 << 10) | (ao3 << 12);
}

void uploadPackedBuffer(
    uint32_t& vao, uint32_t& vbo, uint32_t& ebo,
    uint32_t& indexCount, uint32_t& indexType,
    MeshData& mesh) {
  if (mesh.indices.empty()) {
    indexCount = 0;
    return;
  }
  if (!vao) {
    glGenVertexArrays(1, &vao);
    glGenBuffers(1, &vbo);
    glGenBuffers(1, &ebo);
  }
  glBindVertexArray(vao);

  glBindBuffer(GL_ARRAY_BUFFER, vbo);
  glBufferData(GL_ARRAY_BUFFER,
               static_cast<GLsizeiptr>(mesh.vertices.size() * sizeof(VoxelVertex)),
               mesh.vertices.data(), GL_STATIC_DRAW);

  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, ebo);
  if (mesh.vertices.size() <= 65535) {
    mesh.shortIndices.resize(mesh.indices.size());
    for (size_t i = 0; i < mesh.indices.size(); ++i) {
      mesh.shortIndices[i] = static_cast<uint16_t>(mesh.indices[i]);
    }
    glBufferData(GL_ELEMENT_ARRAY_BUFFER,
                 static_cast<GLsizeiptr>(mesh.shortIndices.size() * sizeof(uint16_t)),
                 mesh.shortIndices.data(), GL_STATIC_DRAW);
    indexType = GL_UNSIGNED_SHORT;
  } else {
    glBufferData(GL_ELEMENT_ARRAY_BUFFER,
                 static_cast<GLsizeiptr>(mesh.indices.size() * sizeof(uint32_t)),
                 mesh.indices.data(), GL_STATIC_DRAW);
    indexType = GL_UNSIGNED_INT;
  }

  constexpr GLsizei stride = sizeof(VoxelVertex);
  glEnableVertexAttribArray(0);
  glVertexAttribPointer(0, 4, GL_UNSIGNED_BYTE, GL_FALSE, stride, reinterpret_cast<void*>(offsetof(VoxelVertex, lx)));
  glEnableVertexAttribArray(1);
  glVertexAttribPointer(1, 4, GL_UNSIGNED_BYTE, GL_FALSE, stride, reinterpret_cast<void*>(offsetof(VoxelVertex, tileIdx)));
  glEnableVertexAttribArray(2);
  glVertexAttribPointer(2, 2, GL_UNSIGNED_BYTE, GL_FALSE, stride, reinterpret_cast<void*>(offsetof(VoxelVertex, u)));

  glBindVertexArray(0);
  indexCount = static_cast<uint32_t>(mesh.indices.size());
}

template <typename Fn>
void sweepGreedy(std::array<int32_t, CHUNK_SIZE * SECTION_HEIGHT>& mask, int uSize, int vSize, Fn&& onQuad) {
  for (int v = 0; v < vSize; ++v) {
    int u = 0;
    int rowOff = v * uSize;
    while (u < uSize) {
      int32_t key = mask[rowOff + u];
      if (key == 0) { ++u; continue; }
      int w = 1;
      while (u + w < uSize && mask[rowOff + u + w] == key) ++w;
      int h = 1;
      while (v + h < vSize) {
        int nextRow = (v + h) * uSize;
        bool ok = true;
        for (int k = 0; k < w; ++k) {
          if (mask[nextRow + u + k] != key) { ok = false; break; }
        }
        if (!ok) break;
        ++h;
      }
      onQuad(u, v, w, h, key);
      for (int dv = 0; dv < h; ++dv) {
        int clearRow = (v + dv) * uSize;
        for (int du = 0; du < w; ++du) mask[clearRow + u + du] = 0;
      }
      u += w;
    }
  }
}

void pushQuad(
    MeshData& dst, uint8_t faceId, uint8_t tileIdx, uint8_t emissive,
    uint8_t ao0, uint8_t ao1, uint8_t ao2, uint8_t ao3,
    uint8_t x0, uint8_t y0, uint8_t z0,
    uint8_t x1, uint8_t y1, uint8_t z1,
    uint8_t x2, uint8_t y2, uint8_t z2,
    uint8_t x3, uint8_t y3, uint8_t z3,
    uint8_t w, uint8_t h) {
  uint32_t base = static_cast<uint32_t>(dst.vertices.size());
  dst.vertices.push_back({x0, y0, z0, faceId, tileIdx, ao0, emissive, 0, 0, h, 0, 0});
  dst.vertices.push_back({x1, y1, z1, faceId, tileIdx, ao1, emissive, 0, w, h, 0, 0});
  dst.vertices.push_back({x2, y2, z2, faceId, tileIdx, ao2, emissive, 0, w, 0, 0, 0});
  dst.vertices.push_back({x3, y3, z3, faceId, tileIdx, ao3, emissive, 0, 0, 0, 0, 0});

  if (ao0 + ao2 > ao1 + ao3) {
    dst.indices.insert(dst.indices.end(), {base, base + 1, base + 2, base, base + 2, base + 3});
  } else {
    dst.indices.insert(dst.indices.end(), {base + 1, base + 2, base + 3, base + 1, base + 3, base});
  }
}

} // namespace

Chunk::Chunk(int cx, int cz, int height)
    : cx_(cx),
      cz_(cz),
      height_(height),
      numSections_((height + SECTION_HEIGHT - 1) / SECTION_HEIGHT),
      minY_(height - 1),
      blocks_(static_cast<size_t>(CHUNK_SIZE) * height * CHUNK_SIZE, BlockId::Air),
      sectionNonAir_(numSections_, 0),
      sectionOpaque_(numSections_, 0),
      sections_(numSections_) {
  for (int sy = 0; sy < numSections_; ++sy) {
    sections_[sy].sy = sy;
  }
}

Chunk::~Chunk() {
  for (auto& sec : sections_) {
    if (sec.solidVao) {
      glDeleteVertexArrays(1, &sec.solidVao);
      glDeleteBuffers(1, &sec.solidVbo);
      glDeleteBuffers(1, &sec.solidEbo);
    }
    if (sec.waterVao) {
      glDeleteVertexArrays(1, &sec.waterVao);
      glDeleteBuffers(1, &sec.waterVbo);
      glDeleteBuffers(1, &sec.waterEbo);
    }
  }
}

BlockId Chunk::getLocal(int lx, int y, int lz) const {
  if (y < 0 || y >= height_) return BlockId::Air;
  return blocks_[static_cast<size_t>((y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx)];
}

void Chunk::setLocal(int lx, int y, int lz, BlockId id) {
  if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= height_) return;
  const size_t idx = static_cast<size_t>((y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx);
  BlockId prev = blocks_[idx];
  if (prev == id) return;

  blocks_[idx] = id;
  const int sy = y / SECTION_HEIGHT;
  if (prev != BlockId::Air) {
    --sectionNonAir_[sy];
    if (isOccluding(prev)) --sectionOpaque_[sy];
  }
  if (id != BlockId::Air) {
    ++sectionNonAir_[sy];
    if (isOccluding(id)) ++sectionOpaque_[sy];
    minY_ = std::min(minY_, y);
    maxY_ = std::max(maxY_, y);
  }
  sections_[sy].dirty = true;
  const int localY = y & (SECTION_HEIGHT - 1);
  if (localY == 0 && sy > 0) sections_[sy - 1].dirty = true;
  if (localY == SECTION_HEIGHT - 1 && sy + 1 < numSections_) sections_[sy + 1].dirty = true;
}

bool Chunk::isDirty() const {
  for (const auto& s : sections_) {
    if (s.dirty) return true;
  }
  return false;
}

void Chunk::markDirty() {
  for (auto& s : sections_) s.dirty = true;
}

void Chunk::markSectionDirty(int sy) {
  if (sy >= 0 && sy < numSections_) sections_[sy].dirty = true;
}

bool Chunk::isSectionFullyOccluded(int sy, const ChunkNeighbors& n) const {
  if (sectionOpaque_[sy] < SECTION_VOXEL_COUNT) return false;
  if (sy == 0 || sectionOpaque_[sy - 1] < SECTION_VOXEL_COUNT) return false;
  if (sy + 1 >= numSections_ || sectionOpaque_[sy + 1] < SECTION_VOXEL_COUNT) return false;
  if (!n.posX || n.posX->sectionOpaque_[sy] < SECTION_VOXEL_COUNT) return false;
  if (!n.negX || n.negX->sectionOpaque_[sy] < SECTION_VOXEL_COUNT) return false;
  if (!n.posZ || n.posZ->sectionOpaque_[sy] < SECTION_VOXEL_COUNT) return false;
  if (!n.negZ || n.negZ->sectionOpaque_[sy] < SECTION_VOXEL_COUNT) return false;
  return true;
}

void Chunk::buildSectionMeshCPU(
    int sy, const ChunkNeighbors& neighbors, MeshData& outSolid, MeshData& outWater, bool computeAO) {
  outSolid.clear();
  outWater.clear();
  if (sectionNonAir_[sy] == 0 || isSectionFullyOccluded(sy, neighbors)) {
    sections_[sy].dirty = false;
    return;
  }

  const int yBase = sy * SECTION_HEIGHT;
  auto& mask = outSolid.greedyMask;

  // +Y (0) and -Y (1) slices inside 16x16x16 section
  for (int pass = 0; pass < 2; ++pass) {
    bool isTop = (pass == 0);
    int ny = isTop ? 1 : -1;
    uint8_t faceId = isTop ? 0 : 1;

    for (int ly = 0; ly < SECTION_HEIGHT; ++ly) {
      int y = yBase + ly;
      int py = y + ny;
      bool anyFace = false;
      for (int lz = 0; lz < CHUNK_SIZE; ++lz) {
        for (int lx = 0; lx < CHUNK_SIZE; ++lx) {
          BlockId b = getLocal(lx, y, lz);
          BlockId nb = fastLookup(*this, neighbors, lx, py, lz);
          if (!shouldEmitFace(b, nb)) { mask[lz * CHUNK_SIZE + lx] = 0; continue; }
          anyFace = true;
          auto meta = getBlockMeta(b);
          if (!computeAO || b == BlockId::Water || meta.emissive > 0.0f) {
            mask[lz * CHUNK_SIZE + lx] = packKey(b, 3, 3, 3, 3);
          } else {
            int xm = isOccluding(fastLookup(*this, neighbors, lx - 1, py, lz));
            int xp = isOccluding(fastLookup(*this, neighbors, lx + 1, py, lz));
            int zm = isOccluding(fastLookup(*this, neighbors, lx, py, lz - 1));
            int zp = isOccluding(fastLookup(*this, neighbors, lx, py, lz + 1));
            int mm = isOccluding(fastLookup(*this, neighbors, lx - 1, py, lz - 1));
            int pm = isOccluding(fastLookup(*this, neighbors, lx + 1, py, lz - 1));
            int mp = isOccluding(fastLookup(*this, neighbors, lx - 1, py, lz + 1));
            int pp = isOccluding(fastLookup(*this, neighbors, lx + 1, py, lz + 1));
            mask[lz * CHUNK_SIZE + lx] = isTop
              ? packKey(b, aoLevel(xm, zp, mp), aoLevel(xp, zp, pp), aoLevel(xp, zm, pm), aoLevel(xm, zm, mm))
              : packKey(b, aoLevel(xm, zm, mm), aoLevel(xp, zm, pm), aoLevel(xp, zp, pp), aoLevel(xm, zp, mp));
          }
        }
      }
      if (!anyFace) continue;

      sweepGreedy(mask, CHUNK_SIZE, CHUNK_SIZE, [&](int u, int v, int w, int h, int32_t key) {
        auto b = static_cast<BlockId>(key & 63);
        auto meta = getBlockMeta(b);
        MeshData& dst = (b == BlockId::Water) ? outWater : outSolid;
        uint8_t tile = isTop ? meta.tileTop : meta.tileBottom;
        uint8_t em = static_cast<uint8_t>(meta.emissive * 255.0f);
        uint8_t a0 = (key >> 6) & 3, a1 = (key >> 8) & 3, a2 = (key >> 10) & 3, a3 = (key >> 12) & 3;
        if (isTop) {
          uint8_t yy = static_cast<uint8_t>(ly + 1);
          pushQuad(dst, faceId, tile, em, a0, a1, a2, a3,
                   u, yy, v + h, u + w, yy, v + h, u + w, yy, v, u, yy, v, w, h);
        } else {
          uint8_t yy = static_cast<uint8_t>(ly);
          pushQuad(dst, faceId, tile, em, a0, a1, a2, a3,
                   u, yy, v, u + w, yy, v, u + w, yy, v + h, u, yy, v + h, w, h);
        }
      });
    }
  }

  // +X (2), -X (3), +Z (4), -Z (5) sweeps
  for (int axis = 0; axis < 4; ++axis) {
    bool isX = axis < 2;
    bool isPos = (axis % 2 == 0);
    int dir = isPos ? 1 : -1;
    uint8_t faceId = static_cast<uint8_t>(2 + axis);

    for (int d = 0; d < CHUNK_SIZE; ++d) {
      int pd = d + dir;
      bool anyFace = false;
      for (int ly = 0; ly < SECTION_HEIGHT; ++ly) {
        int y = yBase + ly;
        for (int s = 0; s < CHUNK_SIZE; ++s) {
          int lx = isX ? d : s;
          int lz = isX ? s : d;
          int nx = isX ? pd : s;
          int nz = isX ? s : pd;
          BlockId b = getLocal(lx, y, lz);
          BlockId nb = fastLookup(*this, neighbors, nx, y, nz);
          if (!shouldEmitFace(b, nb)) { mask[ly * CHUNK_SIZE + s] = 0; continue; }
          anyFace = true;
          mask[ly * CHUNK_SIZE + s] = packKey(b, 3, 3, 3, 3);
        }
      }
      if (!anyFace) continue;

      sweepGreedy(mask, CHUNK_SIZE, SECTION_HEIGHT, [&](int u, int v, int w, int h, int32_t key) {
        auto b = static_cast<BlockId>(key & 63);
        auto meta = getBlockMeta(b);
        MeshData& dst = (b == BlockId::Water) ? outWater : outSolid;
        uint8_t em = static_cast<uint8_t>(meta.emissive * 255.0f);
        uint8_t yy = static_cast<uint8_t>(v);
        if (isX) {
          uint8_t xx = static_cast<uint8_t>(isPos ? d + 1 : d);
          if (isPos) pushQuad(dst, faceId, meta.tileSide, em, 3, 3, 3, 3, xx, yy, u + w, xx, yy, u, xx, yy + h, u, xx, yy + h, u + w, w, h);
          else       pushQuad(dst, faceId, meta.tileSide, em, 3, 3, 3, 3, xx, yy, u, xx, yy, u + w, xx, yy + h, u + w, xx, yy + h, u, w, h);
        } else {
          uint8_t zz = static_cast<uint8_t>(isPos ? d + 1 : d);
          if (isPos) pushQuad(dst, faceId, meta.tileSide, em, 3, 3, 3, 3, u, yy, zz, u + w, yy, zz, u + w, yy + h, zz, u, yy + h, zz, w, h);
          else       pushQuad(dst, faceId, meta.tileSide, em, 3, 3, 3, 3, u + w, yy, zz, u, yy, zz, u, yy + h, zz, u + w, yy + h, zz, w, h);
        }
      });
    }
  }

  sections_[sy].dirty = false;
}

void Chunk::uploadSectionToOpenGL(int sy, MeshData& solid, MeshData& water) {
  auto& sec = sections_[sy];
  uploadPackedBuffer(sec.solidVao, sec.solidVbo, sec.solidEbo, sec.solidIndexCount, sec.solidIndexType, solid);
  uploadPackedBuffer(sec.waterVao, sec.waterVbo, sec.waterEbo, sec.waterIndexCount, sec.waterIndexType, water);
}

void Chunk::drawSectionSolid(int sy) const {
  const auto& sec = sections_[sy];
  if (!sec.solidVao || sec.solidIndexCount == 0) return;
  glBindVertexArray(sec.solidVao);
  glDrawElements(GL_TRIANGLES, static_cast<GLsizei>(sec.solidIndexCount), sec.solidIndexType, nullptr);
}

void Chunk::drawSectionWater(int sy) const {
  const auto& sec = sections_[sy];
  if (!sec.waterVao || sec.waterIndexCount == 0) return;
  glBindVertexArray(sec.waterVao);
  glDrawElements(GL_TRIANGLES, static_cast<GLsizei>(sec.waterIndexCount), sec.waterIndexType, nullptr);
}

} // namespace voxel
