#pragma once
#include "Block.hpp"
#include <array>
#include <cstdint>
#include <vector>

namespace voxel {

inline constexpr int CHUNK_SIZE = 16;
inline constexpr int SECTION_HEIGHT = 16;
inline constexpr int SECTION_VOXEL_COUNT = CHUNK_SIZE * SECTION_HEIGHT * CHUNK_SIZE;
inline constexpr int ATLAS_TILES_PER_ROW = 16;

struct WorldConfig {
  int groundDepth = 100; // Base solid ground strata depth (4..200)
  int topsoilDepth = 4;
  int hillAmplitude = 12;
  bool superflat = false;
  bool bedrockFloor = true;
  int worldHeight = 160; // Multiple of SECTION_HEIGHT (16)
};

// Compact 12-byte vertex (70% smaller than 40-byte unpacked float layout)
struct alignas(4) VoxelVertex {
  uint8_t lx, ly, lz, faceId;
  uint8_t tileIdx, ao, emissive, pad0;
  uint8_t u, v, pad1, pad2;
};
static_assert(sizeof(VoxelVertex) == 12, "VoxelVertex must remain 12 bytes");

struct MeshData {
  std::vector<VoxelVertex> vertices;
  std::vector<uint32_t> indices;
  std::vector<uint16_t> shortIndices;
  std::array<int32_t, CHUNK_SIZE * SECTION_HEIGHT> greedyMask{};

  void clear() {
    vertices.clear();
    indices.clear();
    shortIndices.clear();
  }
};

struct SectionRender {
  int sy = 0;
  bool dirty = true;
  uint32_t solidVao = 0, solidVbo = 0, solidEbo = 0;
  uint32_t solidIndexCount = 0;
  uint32_t solidIndexType = 0;

  uint32_t waterVao = 0, waterVbo = 0, waterEbo = 0;
  uint32_t waterIndexCount = 0;
  uint32_t waterIndexType = 0;
};

class Chunk;

struct ChunkNeighbors {
  const Chunk* posX = nullptr;
  const Chunk* negX = nullptr;
  const Chunk* posZ = nullptr;
  const Chunk* negZ = nullptr;
};

class Chunk {
public:
  Chunk(int cx, int cz, int height);
  ~Chunk();

  Chunk(const Chunk&) = delete;
  Chunk& operator=(const Chunk&) = delete;

  BlockId getLocal(int lx, int y, int lz) const;
  void setLocal(int lx, int y, int lz, BlockId id);

  bool isSectionFullyOccluded(int sy, const ChunkNeighbors& neighbors) const;
  void buildSectionMeshCPU(
      int sy, const ChunkNeighbors& neighbors, MeshData& outSolid, MeshData& outWater, bool computeAO = true);
  void uploadSectionToOpenGL(int sy, MeshData& solid, MeshData& water);
  void drawSectionSolid(int sy) const;
  void drawSectionWater(int sy) const;

  int cx() const { return cx_; }
  int cz() const { return cz_; }
  int height() const { return height_; }
  int numSections() const { return numSections_; }
  int minY() const { return minY_; }
  int maxY() const { return maxY_; }
  bool isDirty() const;
  bool isSectionDirty(int sy) const { return sections_[sy].dirty; }
  void markDirty();
  void markSectionDirty(int sy);
  bool hasSectionSolid(int sy) const { return sections_[sy].solidIndexCount > 0; }
  bool hasSectionWater(int sy) const { return sections_[sy].waterIndexCount > 0; }

private:
  int cx_;
  int cz_;
  int height_;
  int numSections_;
  int minY_;
  int maxY_ = 0;
  std::vector<BlockId> blocks_;
  std::vector<uint16_t> sectionNonAir_;
  std::vector<uint16_t> sectionOpaque_;
  std::vector<SectionRender> sections_;
};

} // namespace voxel
