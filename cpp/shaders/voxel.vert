#version 330 core

layout(location = 0) in vec4 aPosFace;
layout(location = 1) in vec4 aTileAttr;
layout(location = 2) in vec2 aQuadUV;

uniform mat4 uViewProj;
uniform vec3 uCameraPos;
uniform vec3 uChunkOrigin;

out vec2 vLocalUV;
out vec2 vTileOrigin;
out vec3 vNormal;
out float vAO;
out float vEmissive;
out float vViewDist;

const vec3 NORMALS[6] = vec3[6](
  vec3( 0.0,  1.0,  0.0),
  vec3( 0.0, -1.0,  0.0),
  vec3( 1.0,  0.0,  0.0),
  vec3(-1.0,  0.0,  0.0),
  vec3( 0.0,  0.0,  1.0),
  vec3( 0.0,  0.0, -1.0)
);

const float AO_LUT[4] = float[4](0.22, 0.56, 0.80, 1.0);

void main() {
  vec3 worldPos = uChunkOrigin + aPosFace.xyz;
  int faceId = clamp(int(aPosFace.w + 0.5), 0, 5);
  vNormal = NORMALS[faceId];

  int tileIdx = int(aTileAttr.x + 0.5);
  vTileOrigin = vec2(float(tileIdx % 16) / 16.0, float(tileIdx / 16) / 16.0);
  vLocalUV = aQuadUV;
  vAO = AO_LUT[clamp(int(aTileAttr.y + 0.5), 0, 3)];
  vEmissive = aTileAttr.z / 255.0;

  vViewDist = length(worldPos - uCameraPos);
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
