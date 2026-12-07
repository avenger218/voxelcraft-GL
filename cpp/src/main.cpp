#include <glad/glad.h>
#include <GLFW/glfw3.h>
#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>

#include "voxel/Block.hpp"
#include "voxel/Chunk.hpp"
#include "voxel/Raycast.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <memory>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>

namespace {

inline int64_t chunkKey(int cx, int cz) {
  return (static_cast<int64_t>(cx) << 32) | static_cast<uint32_t>(cz);
}

std::string loadTextFile(const char* path) {
  std::ifstream in(path);
  if (!in.is_open()) {
    std::cerr << "Failed to open shader file: " << path << "\n";
    return {};
  }
  std::ostringstream ss;
  ss << in.rdbuf();
  return ss.str();
}

GLuint compileProgram(const char* vertPath, const char* fragPath) {
  std::string vSrc = loadTextFile(vertPath);
  std::string fSrc = loadTextFile(fragPath);
  const char* vPtr = vSrc.c_str();
  const char* fPtr = fSrc.c_str();

  auto checkShader = [](GLuint shader, const char* label) {
    GLint ok = 0;
    glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
    if (!ok) {
      char log[512];
      glGetShaderInfoLog(shader, sizeof(log), nullptr, log);
      std::cerr << label << " compile error: " << log << "\n";
    }
  };

  GLuint vs = glCreateShader(GL_VERTEX_SHADER);
  glShaderSource(vs, 1, &vPtr, nullptr);
  glCompileShader(vs);
  checkShader(vs, vertPath);

  GLuint fs = glCreateShader(GL_FRAGMENT_SHADER);
  glShaderSource(fs, 1, &fPtr, nullptr);
  glCompileShader(fs);
  checkShader(fs, fragPath);

  GLuint prog = glCreateProgram();
  glAttachShader(prog, vs);
  glAttachShader(prog, fs);
  glLinkProgram(prog);
  GLint linked = 0;
  glGetProgramiv(prog, GL_LINK_STATUS, &linked);
  if (!linked) {
    char log[512];
    glGetProgramInfoLog(prog, sizeof(log), nullptr, log);
    std::cerr << "Program link error: " << log << "\n";
  }
  glDeleteShader(vs);
  glDeleteShader(fs);
  return prog;
}

GLuint createProceduralAtlasTexture() {
  constexpr int kTiles = 16;
  constexpr int kTileSize = 16;
  constexpr int kAtlasSize = kTiles * kTileSize;
  std::vector<uint8_t> pixels(kAtlasSize * kAtlasSize * 4, 255);

  auto setTile = [&](int tileIdx, uint8_t r, uint8_t g, uint8_t b, uint8_t a = 255) {
    int tx = (tileIdx % kTiles) * kTileSize;
    int ty = (tileIdx / kTiles) * kTileSize;
    for (int y = 0; y < kTileSize; ++y) {
      for (int x = 0; x < kTileSize; ++x) {
        uint32_t h = static_cast<uint32_t>(x * 374761393u + y * 668265263u + tileIdx * 1442695041u);
        h = (h ^ (h >> 13)) * 1274126177u;
        int noise = static_cast<int>((h >> 24) & 31) - 16;
        size_t idx = static_cast<size_t>(((ty + y) * kAtlasSize + (tx + x)) * 4);
        pixels[idx + 0] = static_cast<uint8_t>(std::clamp(static_cast<int>(r) + noise, 0, 255));
        pixels[idx + 1] = static_cast<uint8_t>(std::clamp(static_cast<int>(g) + noise, 0, 255));
        pixels[idx + 2] = static_cast<uint8_t>(std::clamp(static_cast<int>(b) + noise, 0, 255));
        pixels[idx + 3] = a;
      }
    }
  };

  setTile(0, 86, 156, 66);
  setTile(1, 128, 92, 58);
  setTile(2, 128, 88, 56);
  setTile(3, 124, 126, 130);
  setTile(4, 112, 114, 118);
  setTile(5, 174, 136, 86);
  setTile(6, 98, 70, 44);
  setTile(7, 178, 138, 88);
  setTile(8, 52, 118, 44);
  setTile(9, 222, 206, 154);
  setTile(10, 178, 224, 240, 110);
  setTile(11, 156, 72, 58);
  setTile(12, 244, 204, 108);
  setTile(13, 42, 120, 214, 195);
  setTile(14, 42, 42, 46);

  GLuint tex = 0;
  glGenTextures(1, &tex);
  glBindTexture(GL_TEXTURE_2D, tex);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, kAtlasSize, kAtlasSize, 0, GL_RGBA, GL_UNSIGNED_BYTE, pixels.data());
  glGenerateMipmap(GL_TEXTURE_2D);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST_MIPMAP_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  return tex;
}

void extractFrustumPlanes(const glm::mat4& m, std::array<glm::vec4, 6>& planes) {
  planes[0] = glm::vec4(m[0][3] + m[0][0], m[1][3] + m[1][0], m[2][3] + m[2][0], m[3][3] + m[3][0]);
  planes[1] = glm::vec4(m[0][3] - m[0][0], m[1][3] - m[1][0], m[2][3] - m[2][0], m[3][3] - m[3][0]);
  planes[2] = glm::vec4(m[0][3] + m[0][1], m[1][3] + m[1][1], m[2][3] + m[2][1], m[3][3] + m[3][1]);
  planes[3] = glm::vec4(m[0][3] - m[0][1], m[1][3] - m[1][1], m[2][3] - m[2][1], m[3][3] - m[3][1]);
  planes[4] = glm::vec4(m[0][3] + m[0][2], m[1][3] + m[1][2], m[2][3] + m[2][2], m[3][3] + m[3][2]);
  planes[5] = glm::vec4(m[0][3] - m[0][2], m[1][3] - m[1][2], m[2][3] - m[2][2], m[3][3] - m[3][2]);
}

bool isSectionVisible(const std::array<glm::vec4, 6>& planes, int cx, int sy, int cz) {
  float minX = static_cast<float>(cx * voxel::CHUNK_SIZE);
  float minY = static_cast<float>(sy * voxel::SECTION_HEIGHT);
  float minZ = static_cast<float>(cz * voxel::CHUNK_SIZE);
  float maxX = minX + voxel::CHUNK_SIZE;
  float maxY = minY + voxel::SECTION_HEIGHT;
  float maxZ = minZ + voxel::CHUNK_SIZE;

  for (const auto& p : planes) {
    float px = p.x >= 0.0f ? maxX : minX;
    float py = p.y >= 0.0f ? maxY : minY;
    float pz = p.z >= 0.0f ? maxZ : minZ;
    if (p.x * px + p.y * py + p.z * pz + p.w < 0.0f) return false;
  }
  return true;
}

enum class GameMode { Survival, Creative };

struct Player {
  glm::vec3 pos{8.5f, 116.0f, 8.5f};
  glm::vec3 vel{0.0f};
  float yaw = -0.65f;
  float pitch = -0.18f;
  GameMode mode = GameMode::Survival;
  bool flyMode = false;
  bool onGround = false;
  voxel::BlockId heldBlock = voxel::BlockId::Cobblestone;

  glm::vec3 forward() const {
    float cp = std::cos(pitch);
    return glm::normalize(glm::vec3(std::cos(yaw) * cp, std::sin(pitch), std::sin(yaw) * cp));
  }
};

} // namespace

int main(int argc, char** argv) {
  voxel::WorldConfig worldCfg;
  for (int i = 1; i < argc; ++i) {
    std::string arg = argv[i];
    if (arg == "--depth" && i + 1 < argc) {
      worldCfg.groundDepth = std::clamp(std::atoi(argv[++i]), 4, 200);
    } else if (arg == "--superflat") {
      worldCfg.superflat = true;
      worldCfg.hillAmplitude = 0;
    } else if (arg == "--no-bedrock") {
      worldCfg.bedrockFloor = false;
    }
  }
  int neededH = worldCfg.groundDepth + worldCfg.hillAmplitude + 44;
  worldCfg.worldHeight = std::clamp(((neededH + 15) / 16) * 16, 64, 320);

  if (!glfwInit()) return -1;

  glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
  glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
  glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);

  GLFWwindow* window = glfwCreateWindow(1280, 720, "VoxelCraft GL [SURVIVAL] - Offline OpenGL 3.3", nullptr, nullptr);
  if (!window) { glfwTerminate(); return -1; }

  glfwMakeContextCurrent(window);
  glfwSwapInterval(1);
  if (!gladLoadGLLoader(reinterpret_cast<GLADloadproc>(glfwGetProcAddress))) return -1;

  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
  glCullFace(GL_BACK);
  glFrontFace(GL_CCW);
  glfwSetInputMode(window, GLFW_CURSOR, GLFW_CURSOR_DISABLED);

  GLuint voxelProgram = compileProgram("shaders/voxel.vert", "shaders/voxel.frag");
  GLuint atlasTex = createProceduralAtlasTexture();
  GLint uViewProj = glGetUniformLocation(voxelProgram, "uViewProj");
  GLint uCameraPos = glGetUniformLocation(voxelProgram, "uCameraPos");
  GLint uChunkOrigin = glGetUniformLocation(voxelProgram, "uChunkOrigin");
  GLint uAtlas = glGetUniformLocation(voxelProgram, "uAtlas");
  GLint uSunDir = glGetUniformLocation(voxelProgram, "uSunDir");
  GLint uSunColor = glGetUniformLocation(voxelProgram, "uSunColor");
  GLint uAmbientColor = glGetUniformLocation(voxelProgram, "uAmbientColor");
  GLint uFogColor = glGetUniformLocation(voxelProgram, "uFogColor");
  GLint uFogStart = glGetUniformLocation(voxelProgram, "uFogStart");
  GLint uFogEnd = glGetUniformLocation(voxelProgram, "uFogEnd");

  std::unordered_map<int64_t, std::unique_ptr<voxel::Chunk>> chunks;
  auto getBlock = [&](int wx, int wy, int wz) -> voxel::BlockId {
    if (wy < 0 || wy >= worldCfg.worldHeight) return voxel::BlockId::Air;
    int cx = static_cast<int>(std::floor(static_cast<float>(wx) / voxel::CHUNK_SIZE));
    int cz = static_cast<int>(std::floor(static_cast<float>(wz) / voxel::CHUNK_SIZE));
    auto it = chunks.find(chunkKey(cx, cz));
    if (it == chunks.end()) return voxel::BlockId::Air;
    int lx = ((wx % voxel::CHUNK_SIZE) + voxel::CHUNK_SIZE) % voxel::CHUNK_SIZE;
    int lz = ((wz % voxel::CHUNK_SIZE) + voxel::CHUNK_SIZE) % voxel::CHUNK_SIZE;
    return it->second->getLocal(lx, wy, lz);
  };

  auto setBlock = [&](int wx, int wy, int wz, voxel::BlockId id) {
    int minEditable = worldCfg.bedrockFloor ? 1 : 0;
    if (wy < minEditable || wy >= worldCfg.worldHeight) return;
    int cx = static_cast<int>(std::floor(static_cast<float>(wx) / voxel::CHUNK_SIZE));
    int cz = static_cast<int>(std::floor(static_cast<float>(wz) / voxel::CHUNK_SIZE));
    auto it = chunks.find(chunkKey(cx, cz));
    if (it == chunks.end()) return;
    int lx = ((wx % voxel::CHUNK_SIZE) + voxel::CHUNK_SIZE) % voxel::CHUNK_SIZE;
    int lz = ((wz % voxel::CHUNK_SIZE) + voxel::CHUNK_SIZE) % voxel::CHUNK_SIZE;
    it->second->setLocal(lx, wy, lz, id);
    int sy = wy / voxel::SECTION_HEIGHT;
    auto markAdj = [&](int nx, int nz) {
      auto adj = chunks.find(chunkKey(nx, nz));
      if (adj != chunks.end()) adj->second->markSectionDirty(sy);
    };
    if (lx == 0) markAdj(cx - 1, cz);
    if (lx == voxel::CHUNK_SIZE - 1) markAdj(cx + 1, cz);
    if (lz == 0) markAdj(cx, cz - 1);
    if (lz == voxel::CHUNK_SIZE - 1) markAdj(cx, cz + 1);
  };

  auto collidesAt = [&](float x, float y, float z) -> bool {
    constexpr float r = 0.28f, h = 1.75f;
    for (int by = static_cast<int>(std::floor(y)); by <= static_cast<int>(std::floor(y + h)); ++by) {
      for (int bz = static_cast<int>(std::floor(z - r)); bz <= static_cast<int>(std::floor(z + r)); ++bz) {
        for (int bx = static_cast<int>(std::floor(x - r)); bx <= static_cast<int>(std::floor(x + r)); ++bx) {
          if (voxel::getBlockMeta(getBlock(bx, by, bz)).solid) return true;
        }
      }
    }
    return false;
  };

  for (int cz = -4; cz <= 4; ++cz) {
    for (int cx = -4; cx <= 4; ++cx) {
      auto chunk = std::make_unique<voxel::Chunk>(cx, cz, worldCfg.worldHeight);
      for (int lz = 0; lz < voxel::CHUNK_SIZE; ++lz) {
        for (int lx = 0; lx < voxel::CHUNK_SIZE; ++lx) {
          int wx = cx * voxel::CHUNK_SIZE + lx;
          int wz = cz * voxel::CHUNK_SIZE + lz;
          int relief = worldCfg.superflat
              ? 0
              : static_cast<int>(0.5f * worldCfg.hillAmplitude * (std::sin(wx * 0.08f) + std::cos(wz * 0.08f)));
          int h = std::clamp(worldCfg.groundDepth + relief, 2, worldCfg.worldHeight - 12);
          for (int y = 0; y <= h; ++y) {
            voxel::BlockId id = (y == 0 && worldCfg.bedrockFloor) ? voxel::BlockId::Bedrock :
                                (y == h) ? voxel::BlockId::Grass :
                                (y >= h - worldCfg.topsoilDepth) ? voxel::BlockId::Dirt : voxel::BlockId::Stone;
            chunk->setLocal(lx, y, lz, id);
          }
        }
      }
      chunks.emplace(chunkKey(cx, cz), std::move(chunk));
    }
  }

  voxel::MeshData solidMesh, waterMesh;
  std::array<glm::vec4, 6> frustumPlanes;
  Player player;
  player.pos.y = static_cast<float>(worldCfg.groundDepth + worldCfg.hillAmplitude + 4);
  double lastX = 0.0, lastY = 0.0;
  bool firstMouse = true;
  bool prevM = false, prevF = false;
  double lastTime = glfwGetTime();

  while (!glfwWindowShouldClose(window)) {
    double now = glfwGetTime();
    float dt = static_cast<float>(std::min(0.05, now - lastTime));
    lastTime = now;

    if (glfwGetKey(window, GLFW_KEY_ESCAPE) == GLFW_PRESS) {
      glfwSetWindowShouldClose(window, GLFW_TRUE);
    }

    bool mDown = glfwGetKey(window, GLFW_KEY_M) == GLFW_PRESS;
    if (mDown && !prevM) {
      player.mode = (player.mode == GameMode::Survival) ? GameMode::Creative : GameMode::Survival;
      player.flyMode = (player.mode == GameMode::Creative);
      player.vel.y = 0.0f;
      glfwSetWindowTitle(window, player.mode == GameMode::Survival
        ? "VoxelCraft GL [SURVIVAL] - Offline OpenGL 3.3"
        : "VoxelCraft GL [CREATIVE] - Offline OpenGL 3.3");
    }
    prevM = mDown;

    bool fDown = glfwGetKey(window, GLFW_KEY_F) == GLFW_PRESS;
    if (fDown && !prevF && player.mode == GameMode::Creative) {
      player.flyMode = !player.flyMode;
      player.vel.y = 0.0f;
    }
    prevF = fDown;

    double mx, my;
    glfwGetCursorPos(window, &mx, &my);
    if (firstMouse) { lastX = mx; lastY = my; firstMouse = false; }
    player.yaw += static_cast<float>(mx - lastX) * 0.0022f;
    player.pitch = glm::clamp(player.pitch - static_cast<float>(my - lastY) * 0.0022f, -1.54f, 1.54f);
    lastX = mx; lastY = my;

    glm::vec3 fwd = player.forward();
    glm::vec3 flatFwd = glm::normalize(glm::vec3(fwd.x, 0.0f, fwd.z));
    glm::vec3 right = glm::normalize(glm::cross(flatFwd, glm::vec3(0.0f, 1.0f, 0.0f)));
    glm::vec3 moveDir{0.0f};
    if (glfwGetKey(window, GLFW_KEY_W) == GLFW_PRESS) moveDir += flatFwd;
    if (glfwGetKey(window, GLFW_KEY_S) == GLFW_PRESS) moveDir -= flatFwd;
    if (glfwGetKey(window, GLFW_KEY_D) == GLFW_PRESS) moveDir += right;
    if (glfwGetKey(window, GLFW_KEY_A) == GLFW_PRESS) moveDir -= right;

    if (player.flyMode && player.mode == GameMode::Creative) {
      float speed = 12.0f * dt;
      player.pos += moveDir * speed;
      if (glfwGetKey(window, GLFW_KEY_SPACE) == GLFW_PRESS) player.pos.y += speed;
      if (glfwGetKey(window, GLFW_KEY_LEFT_SHIFT) == GLFW_PRESS) player.pos.y -= speed;
    } else {
      float speed = 5.5f;
      player.vel.x = moveDir.x * speed;
      player.vel.z = moveDir.z * speed;
      player.vel.y -= 26.0f * dt;
      if (player.onGround && glfwGetKey(window, GLFW_KEY_SPACE) == GLFW_PRESS) {
        player.vel.y = 8.8f;
        player.onGround = false;
      }
      if (!collidesAt(player.pos.x + player.vel.x * dt, player.pos.y + 0.01f, player.pos.z)) player.pos.x += player.vel.x * dt;
      if (!collidesAt(player.pos.x, player.pos.y + 0.01f, player.pos.z + player.vel.z * dt)) player.pos.z += player.vel.z * dt;
      float nextY = player.pos.y + player.vel.y * dt;
      if (!collidesAt(player.pos.x, nextY, player.pos.z)) {
        player.pos.y = nextY;
        player.onGround = false;
      } else {
        if (player.vel.y < 0.0f) player.onGround = true;
        player.vel.y = 0.0f;
      }
    }

    glm::vec3 eye = player.pos + glm::vec3(0.0f, 1.54f, 0.0f);
    auto hit = voxel::raycastVoxel(eye.x, eye.y, eye.z, fwd.x, fwd.y, fwd.z, 6.5f, getBlock);
    if (hit && glfwGetMouseButton(window, GLFW_MOUSE_BUTTON_LEFT) == GLFW_PRESS) {
      setBlock(hit->bx, hit->by, hit->bz, voxel::BlockId::Air);
    } else if (hit && glfwGetMouseButton(window, GLFW_MOUSE_BUTTON_RIGHT) == GLFW_PRESS) {
      setBlock(hit->bx + hit->nx, hit->by + hit->ny, hit->bz + hit->nz, player.heldBlock);
    }

    auto meshStart = std::chrono::steady_clock::now();
    bool budgetReached = false;
    for (auto& [k, chunk] : chunks) {
      if (!chunk->isDirty() || budgetReached) continue;
      int cx = chunk->cx(), cz = chunk->cz();
      auto findNeighbor = [&](int nx, int nz) -> const voxel::Chunk* {
        auto it = chunks.find(chunkKey(nx, nz));
        return it != chunks.end() ? it->second.get() : nullptr;
      };
      voxel::ChunkNeighbors nb{
        findNeighbor(cx + 1, cz), findNeighbor(cx - 1, cz),
        findNeighbor(cx, cz + 1), findNeighbor(cx, cz - 1)
      };
      for (int sy = chunk->numSections() - 1; sy >= 0; --sy) {
        if (!chunk->isSectionDirty(sy)) continue;
        chunk->buildSectionMeshCPU(sy, nb, solidMesh, waterMesh, true);
        chunk->uploadSectionToOpenGL(sy, solidMesh, waterMesh);
        auto elapsed = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - meshStart);
        if (elapsed.count() >= 4.0) { budgetReached = true; break; }
      }
    }

    int w, h;
    glfwGetFramebufferSize(window, &w, &h);
    glViewport(0, 0, w, h);
    glClearColor(0.55f, 0.74f, 0.94f, 1.0f);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);

    glm::mat4 proj = glm::perspective(glm::radians(70.0f), static_cast<float>(w) / std::max(1, h), 0.1f, 320.0f);
    glm::mat4 view = glm::lookAt(eye, eye + fwd, glm::vec3(0.0f, 1.0f, 0.0f));
    glm::mat4 viewProj = proj * view;
    extractFrustumPlanes(viewProj, frustumPlanes);

    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, atlasTex);

    glUseProgram(voxelProgram);
    glUniform1i(uAtlas, 0);
    glUniformMatrix4fv(uViewProj, 1, GL_FALSE, &viewProj[0][0]);
    glUniform3f(uCameraPos, eye.x, eye.y, eye.z);
    glUniform3f(uSunDir, 0.45f, 0.82f, 0.35f);
    glUniform3f(uSunColor, 1.0f, 0.96f, 0.88f);
    glUniform3f(uAmbientColor, 0.58f, 0.65f, 0.74f);
    glUniform3f(uFogColor, 0.55f, 0.74f, 0.94f);
    glUniform1f(uFogStart, 48.0f);
    glUniform1f(uFogEnd, 96.0f);

    for (const auto& [k, chunk] : chunks) {
      for (int sy = 0; sy < chunk->numSections(); ++sy) {
        if (!chunk->hasSectionSolid(sy)) continue;
        if (!isSectionVisible(frustumPlanes, chunk->cx(), sy, chunk->cz())) continue;
        glUniform3f(uChunkOrigin,
                    static_cast<float>(chunk->cx() * voxel::CHUNK_SIZE),
                    static_cast<float>(sy * voxel::SECTION_HEIGHT),
                    static_cast<float>(chunk->cz() * voxel::CHUNK_SIZE));
        chunk->drawSectionSolid(sy);
      }
    }

    glfwSwapBuffers(window);
    glfwPollEvents();
  }

  glDeleteTextures(1, &atlasTex);
  glDeleteProgram(voxelProgram);
  glfwDestroyWindow(window);
  glfwTerminate();
  return 0;
}
