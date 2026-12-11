/**
 * Zero-dependency WebGL2/WebGL1 Cook-Torrance GGX PBR glTF 2.0 (.glb) 3D Viewport
 * for Hi0 Computer inline Hybrid Apps (runs on Host GPU at native display refresh rate).
 *
 * Supports:
 * - glTF 2.0 binary (.glb) node hierarchy, TRS/matrix transforms, normals, TEXCOORD_0
 * - Embedded PNG/JPEG baseColorTexture decoding via Blob + createImageBitmap / Image
 * - Multi-part Scene Outliner metadata, per-part visibility toggling & rim selection highlight
 * - Smooth animated Camera Presets (Iso / Front / Side / Top / Back) & Lighting Rigs
 * - Live clickable XYZ Orientation Gizmo & real millimeter bounding-box readout
 */

export type ViewportShadingMode = 'studio' | 'clay' | 'wire';
export type ViewportCameraPreset = 'iso' | 'front' | 'side' | 'top' | 'back';
export type ViewportLightingPreset = 'studio' | 'warm' | 'rim' | 'daylight';

export interface GlbPartInfo {
  name: string;
  triangles: number;
  visible: boolean;
  materialName: string;
}

export interface GlbLoadStats {
  triangles: number;
  meshes: number;
  materials: number;
  bytes: number;
  dimensionsMm: [number, number, number];
  parts: GlbPartInfo[];
}

interface ParsedMaterial {
  name: string;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive: [number, number, number];
  blend: boolean;
  doubleSided: boolean;
  baseColorTexIdx: number | null;
}

interface ParsedTextureImage {
  mimeType: string;
  bytes: Uint8Array;
}

interface ParsedPrimitive {
  partName: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  hasUvs: boolean;
  indices: Uint32Array;
  material: ParsedMaterial;
  worldMatrix: Float32Array;
  normalMatrix: Float32Array;
  triangleCount: number;
}

interface ParsedGlbScene {
  primitives: ParsedPrimitive[];
  images: ParsedTextureImage[];
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  radius: number;
  triangles: number;
  materialCount: number;
  parts: GlbPartInfo[];
}

interface GpuPrimitive {
  partName: string;
  posBuf: WebGLBuffer;
  normBuf: WebGLBuffer;
  uvBuf: WebGLBuffer;
  hasUvs: boolean;
  idxBuf: WebGLBuffer;
  wireBuf: WebGLBuffer | null;
  indexCount: number;
  wireCount: number;
  indexType: number;
  material: ParsedMaterial;
  worldMatrix: Float32Array;
  normalMatrix: Float32Array;
  /** World-space triangles & AABB for sub-millisecond direct 3D click-to-pick raycasting. */
  worldPositions: Float32Array;
  indices: Uint32Array;
  aabbMin: [number, number, number];
  aabbMax: [number, number, number];
}

// ---------- Minimal 4x4 / 3x3 column-major matrix math ----------

function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const c4 = c * 4;
    const b0 = b[c4];
    const b1 = b[c4 + 1];
    const b2 = b[c4 + 2];
    const b3 = b[c4 + 3];
    out[c4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4FromTRS(t?: number[], r?: number[], s?: number[]): Float32Array {
  const tx = t?.[0] ?? 0;
  const ty = t?.[1] ?? 0;
  const tz = t?.[2] ?? 0;
  const qx = r?.[0] ?? 0;
  const qy = r?.[1] ?? 0;
  const qz = r?.[2] ?? 0;
  const qw = r?.[3] ?? 1;
  const sx = s?.[0] ?? 1;
  const sy = s?.[1] ?? 1;
  const sz = s?.[2] ?? 1;

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  const out = new Float32Array(16);
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
  return out;
}

function mat3NormalFromMat4(m: Float32Array): Float32Array {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];

  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;

  let det = a00 * b01 + a01 * b11 + a02 * b21;
  const out = new Float32Array(9);
  if (Math.abs(det) < 1e-8) {
    out[0] = 1; out[4] = 1; out[8] = 1;
    return out;
  }
  det = 1.0 / det;
  out[0] = b01 * det;
  out[1] = b11 * det;
  out[2] = b21 * det;
  out[3] = (-a22 * a01 + a02 * a21) * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a21 * a00 + a01 * a20) * det;
  out[6] = (a12 * a01 - a02 * a11) * det;
  out[7] = (-a12 * a00 + a02 * a10) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / Math.max(aspect, 0.01);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(
  eye: [number, number, number],
  target: [number, number, number],
  up: [number, number, number],
): Float32Array {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-6) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= len; xy /= len; xz /= len;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const out = new Float32Array(16);
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

// ---------- glTF 2.0 Binary (.glb) Parser ----------

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfJson {
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{
    name?: string;
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }>;
  meshes?: Array<{
    name?: string;
    primitives?: Array<{
      attributes?: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }>;
  }>;
  materials?: Array<{
    name?: string;
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: { index: number };
      metallicFactor?: number;
      roughnessFactor?: number;
    };
    emissiveFactor?: number[];
    alphaMode?: string;
    doubleSided?: boolean;
  }>;
  textures?: Array<{ source?: number }>;
  images?: Array<{ bufferView?: number; mimeType?: string; uri?: string }>;
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
}

function readAccessorFloats(
  gltf: GltfJson,
  bin: DataView,
  accessorIdx: number,
  components: number,
): Float32Array | null {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize = acc.componentType === 5126 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : compSize * components;
  const out = new Float32Array(acc.count * components);
  for (let i = 0; i < acc.count; i++) {
    const rowOff = baseOffset + i * stride;
    for (let c = 0; c < components; c++) {
      const off = rowOff + c * compSize;
      if (acc.componentType === 5126) {
        out[i * components + c] = bin.getFloat32(off, true);
      } else if (acc.componentType === 5123) {
        out[i * components + c] = bin.getUint16(off, true) / 65535;
      } else {
        out[i * components + c] = bin.getUint8(off) / 255;
      }
    }
  }
  return out;
}

function readAccessorIndices(gltf: GltfJson, bin: DataView, accessorIdx: number): Uint32Array | null {
  const acc = gltf.accessors?.[accessorIdx];
  if (!acc || acc.bufferView === undefined) return null;
  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize = acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : compSize;
  const out = new Uint32Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    if (acc.componentType === 5125) {
      out[i] = bin.getUint32(off, true);
    } else if (acc.componentType === 5123) {
      out[i] = bin.getUint16(off, true);
    } else {
      out[i] = bin.getUint8(off);
    }
  }
  return out;
}

function computeSmoothNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  return normals;
}

function parseMaterial(gltf: GltfJson, idx?: number): ParsedMaterial {
  const raw = idx !== undefined ? gltf.materials?.[idx] : undefined;
  const pbr = raw?.pbrMetallicRoughness;
  const bc = pbr?.baseColorFactor;
  const em = raw?.emissiveFactor;
  const alpha = bc && bc.length >= 4 ? bc[3] : 1;
  let baseColorTexIdx: number | null = null;
  if (pbr?.baseColorTexture && typeof pbr.baseColorTexture.index === 'number') {
    const tex = gltf.textures?.[pbr.baseColorTexture.index];
    if (tex && typeof tex.source === 'number') {
      baseColorTexIdx = tex.source;
    }
  }
  return {
    name: raw?.name?.trim() || `Material ${(idx ?? 0) + 1}`,
    baseColor: [
      bc?.[0] ?? 0.78,
      bc?.[1] ?? 0.8,
      bc?.[2] ?? 0.84,
      alpha,
    ],
    metallic: typeof pbr?.metallicFactor === 'number' ? pbr.metallicFactor : 0.1,
    roughness: typeof pbr?.roughnessFactor === 'number' ? Math.max(0.05, pbr.roughnessFactor) : 0.45,
    emissive: [em?.[0] ?? 0, em?.[1] ?? 0, em?.[2] ?? 0],
    blend: raw?.alphaMode === 'BLEND' || alpha < 0.99,
    doubleSided: Boolean(raw?.doubleSided),
    baseColorTexIdx,
  };
}

export function parseGlb(buffer: ArrayBuffer): ParsedGlbScene {
  if (buffer.byteLength < 20) {
    throw new Error('GLB buffer too small');
  }
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error('Invalid glTF 2.0 binary header');
  }

  let offset = 12;
  let gltf: GltfJson | null = null;
  let binView: DataView | null = null;
  let binByteOffset = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + chunkLen > buffer.byteLength) break;
    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(buffer, dataStart, chunkLen));
      gltf = JSON.parse(text) as GltfJson;
    } else if (chunkType === 0x004e4942) {
      binView = new DataView(buffer, dataStart, chunkLen);
      binByteOffset = dataStart;
    }
    offset = dataStart + chunkLen;
  }

  if (!gltf || !binView) {
    throw new Error('Missing JSON or BIN chunk in GLB');
  }

  const images: ParsedTextureImage[] = [];
  for (const img of gltf.images ?? []) {
    if (img.bufferView !== undefined) {
      const bv = gltf.bufferViews?.[img.bufferView];
      if (bv) {
        const start = binByteOffset + (bv.byteOffset ?? 0);
        const bytes = new Uint8Array(buffer.slice(start, start + bv.byteLength));
        images.push({ mimeType: img.mimeType || 'image/png', bytes });
        continue;
      }
    }
    images.push({ mimeType: 'image/png', bytes: new Uint8Array(0) });
  }

  const primitives: ParsedPrimitive[] = [];
  const partsMap = new Map<string, GlbPartInfo>();
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;

  const visitNode = (nodeIdx: number, parentMat: Float32Array) => {
    const node = gltf!.nodes?.[nodeIdx];
    if (!node) return;
    const localMat =
      Array.isArray(node.matrix) && node.matrix.length === 16
        ? new Float32Array(node.matrix)
        : mat4FromTRS(node.translation, node.rotation, node.scale);
    const worldMat = mat4Mul(parentMat, localMat);

    if (node.mesh !== undefined) {
      const mesh = gltf!.meshes?.[node.mesh];
      const partName = node.name?.trim() || mesh?.name?.trim() || `Part_${nodeIdx}`;
      for (const prim of mesh?.primitives ?? []) {
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        const posIdx = prim.attributes?.POSITION;
        if (posIdx === undefined) continue;
        const positions = readAccessorFloats(gltf!, binView!, posIdx, 3);
        if (!positions || positions.length < 9) continue;

        let indices: Uint32Array;
        if (prim.indices !== undefined) {
          const parsedIdx = readAccessorIndices(gltf!, binView!, prim.indices);
          if (!parsedIdx || parsedIdx.length < 3) continue;
          indices = parsedIdx;
        } else {
          const vertCount = Math.floor(positions.length / 3);
          indices = new Uint32Array(vertCount);
          for (let i = 0; i < vertCount; i++) indices[i] = i;
        }

        const normIdx = prim.attributes?.NORMAL;
        const normals =
          (normIdx !== undefined ? readAccessorFloats(gltf!, binView!, normIdx, 3) : null) ??
          computeSmoothNormals(positions, indices);

        const uvIdx = prim.attributes?.TEXCOORD_0;
        const parsedUvs = uvIdx !== undefined ? readAccessorFloats(gltf!, binView!, uvIdx, 2) : null;
        const uvs = parsedUvs ?? new Float32Array((positions.length / 3) * 2);

        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i];
          const y = positions[i + 1];
          const z = positions[i + 2];
          const wx = worldMat[0] * x + worldMat[4] * y + worldMat[8] * z + worldMat[12];
          const wy = worldMat[1] * x + worldMat[5] * y + worldMat[9] * z + worldMat[13];
          const wz = worldMat[2] * x + worldMat[6] * y + worldMat[10] * z + worldMat[14];
          if (wx < min[0]) min[0] = wx;
          if (wy < min[1]) min[1] = wy;
          if (wz < min[2]) min[2] = wz;
          if (wx > max[0]) max[0] = wx;
          if (wy > max[1]) max[1] = wy;
          if (wz > max[2]) max[2] = wz;
        }

        const mat = parseMaterial(gltf!, prim.material);
        const triCount = Math.floor(indices.length / 3);
        triangles += triCount;

        const existingPart = partsMap.get(partName);
        if (existingPart) {
          existingPart.triangles += triCount;
        } else {
          partsMap.set(partName, {
            name: partName,
            triangles: triCount,
            visible: true,
            materialName: mat.name,
          });
        }

        primitives.push({
          partName,
          positions,
          normals,
          uvs,
          hasUvs: Boolean(parsedUvs),
          indices,
          material: mat,
          worldMatrix: worldMat,
          normalMatrix: mat3NormalFromMat4(worldMat),
          triangleCount: triCount,
        });
      }
    }

    for (const childIdx of node.children ?? []) {
      visitNode(childIdx, worldMat);
    }
  };

  const rootScene = gltf.scenes?.[gltf.scene ?? 0];
  const rootNodes = rootScene?.nodes ?? gltf.nodes?.map((_, idx) => idx) ?? [];
  const ident = mat4Identity();
  for (const idx of rootNodes) {
    visitNode(idx, ident);
  }

  if (!Number.isFinite(min[0])) {
    min[0] = -1; min[1] = -1; min[2] = -1;
    max[0] = 1; max[1] = 1; max[2] = 1;
  }

  const center: [number, number, number] = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];
  const radius = Math.max(
    0.02,
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5,
  );

  return {
    primitives,
    images,
    min,
    max,
    center,
    radius,
    triangles,
    materialCount: gltf.materials?.length ?? 1,
    parts: Array.from(partsMap.values()),
  };
}

// ---------- Cook-Torrance GGX PBR + Texture + Multi-Rig Lighting Shaders ----------

const PBR_VS = `
precision highp float;
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec2 aUv;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec2 vUv;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(uNormalMat * aNorm);
  vUv = aUv;
  gl_Position = uProj * uView * wp;
}
`;

const PBR_FS = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec2 vUv;

uniform vec3 uCamPos;
uniform vec4 uBaseColor;
uniform float uMetallic;
uniform float uRoughness;
uniform vec3 uEmissive;
uniform int uMode; // 0 = studio PBR, 1 = clay matcap, 2 = wire surface
uniform int uLightRig; // 0 = studio, 1 = warm, 2 = rim, 3 = daylight
uniform float uLightExposure;
uniform float uLightTheme;
uniform float uHasTex;
uniform float uSelected;
uniform sampler2D uBaseTex;

const float PI = 3.14159265359;

float D_GGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float G_SchlickGGX(float NdotV, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

float G_Smith(float NdotV, float NdotL, float rough) {
  return G_SchlickGGX(NdotV, rough) * G_SchlickGGX(NdotL, rough);
}

vec3 F_Schlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalStudioEnv(vec3 R, float rough) {
  float y = clamp(R.y, -1.0, 1.0);
  vec3 skyTop = mix(vec3(0.24, 0.28, 0.36), vec3(0.78, 0.82, 0.90), uLightTheme);
  vec3 horizon = mix(vec3(0.08, 0.10, 0.14), vec3(0.46, 0.50, 0.56), uLightTheme);
  vec3 ground = mix(vec3(0.03, 0.035, 0.045), vec3(0.22, 0.24, 0.28), uLightTheme);
  if (uLightRig == 1) {
    skyTop = vec3(0.42, 0.30, 0.22);
    horizon = vec3(0.18, 0.12, 0.09);
  } else if (uLightRig == 2) {
    skyTop = vec3(0.10, 0.15, 0.26);
    horizon = vec3(0.04, 0.06, 0.11);
  } else if (uLightRig == 3) {
    skyTop = vec3(0.68, 0.78, 0.92);
    horizon = vec3(0.46, 0.49, 0.54);
  }
  vec3 env = y >= 0.0 ? mix(horizon, skyTop, pow(y, 0.65)) : mix(horizon, ground, pow(-y, 0.6));

  float sharp = mix(46.0, 3.0, rough * rough);
  vec3 box1Dir = normalize(vec3(0.35, 0.88, 0.32));
  vec3 box2Dir = normalize(vec3(-0.78, 0.42, 0.46));
  vec3 box3Dir = normalize(vec3(0.18, 0.22, -0.95));
  float b1 = pow(max(dot(R, box1Dir), 0.0), sharp);
  float b2 = pow(max(dot(R, box2Dir), 0.0), sharp * 0.7);
  float b3 = pow(max(dot(R, box3Dir), 0.0), sharp * 0.8);
  vec3 c1 = uLightRig == 1 ? vec3(1.85, 1.35, 0.85) : vec3(1.60, 1.56, 1.50);
  vec3 c2 = uLightRig == 2 ? vec3(0.45, 0.95, 1.80) : vec3(0.75, 0.92, 1.25);
  vec3 c3 = uLightRig == 2 ? vec3(1.75, 0.68, 0.36) : vec3(1.15, 0.88, 0.68);
  env += c1 * b1 * mix(1.0, 0.25, rough);
  env += c2 * b2 * mix(0.85, 0.2, rough);
  env += c3 * b3 * mix(0.75, 0.18, rough);
  return env;
}

vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 lightCol, vec3 albedo, float metallic, float rough, vec3 F0) {
  vec3 H = normalize(V + L);
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);
  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float HdotV = max(dot(H, V), 0.0);

  float D = D_GGX(NdotH, rough);
  float G = G_Smith(NdotV, NdotL, rough);
  vec3 F = F_Schlick(HdotV, F0);
  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  return (kD * albedo / PI + spec) * lightCol * NdotL;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vWorldNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.001);

  if (uMode == 2) {
    float rim = pow(1.0 - NdotV, 2.0);
    vec3 fillCol = mix(vec3(0.07, 0.10, 0.16), vec3(0.18, 0.30, 0.48), rim);
    if (uSelected > 0.5) fillCol += vec3(0.12, 0.24, 0.45) * (0.35 + rim);
    gl_FragColor = vec4(fillCol, 0.94);
    return;
  }

  vec4 texel = uHasTex > 0.5 ? texture2D(uBaseTex, vUv) : vec4(1.0);
  vec3 texLinear = pow(texel.rgb, vec3(2.2));
  vec3 albedo = uBaseColor.rgb * texLinear;
  float metallic = clamp(uMetallic, 0.0, 1.0);
  float rough = clamp(uRoughness, 0.05, 1.0);
  vec3 emissive = uEmissive;

  if (uMode == 1) {
    albedo = vec3(0.77, 0.73, 0.68);
    metallic = 0.02;
    rough = 0.56;
    emissive = vec3(0.0);
  }

  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  vec3 keyDir = normalize(vec3(0.52, 0.82, 0.58));
  vec3 fillDir = normalize(vec3(-0.78, 0.35, 0.45));
  vec3 rimDir = normalize(vec3(0.12, 0.28, -0.92));

  vec3 keyCol = vec3(2.85, 2.78, 2.68);
  vec3 fillCol = vec3(0.95, 1.15, 1.48);
  vec3 rimCol = vec3(1.45, 1.22, 0.96);

  if (uLightRig == 1) {
    // Warm architectural gallery
    keyCol = vec3(3.15, 2.45, 1.75);
    fillCol = vec3(0.85, 0.72, 0.60);
    rimCol = vec3(2.10, 1.32, 0.68);
  } else if (uLightRig == 2) {
    // Dramatic dark rim studio
    keyCol = vec3(1.35, 1.48, 1.75);
    fillCol = vec3(0.45, 0.92, 1.65);
    rimCol = vec3(2.85, 1.42, 0.72);
  } else if (uLightRig == 3) {
    // Bright crisp daylight
    keyCol = vec3(3.25, 3.22, 3.15);
    fillCol = vec3(1.55, 1.68, 1.85);
    rimCol = vec3(1.25, 1.22, 1.18);
  }

  vec3 Lo = vec3(0.0);
  Lo += evalLight(N, V, keyDir, keyCol, albedo, metallic, rough, F0);
  Lo += evalLight(N, V, fillDir, fillCol, albedo, metallic, rough, F0);
  Lo += evalLight(N, V, rimDir, rimCol, albedo, metallic, rough, F0);

  vec3 R = reflect(-V, N);
  vec3 envSpec = evalStudioEnv(R, rough);
  vec3 F_env = F_Schlick(NdotV, F0) * (1.0 - rough * 0.52);
  vec3 kD_env = (vec3(1.0) - F_env) * (1.0 - metallic);
  vec3 hemi = mix(
    mix(vec3(0.07, 0.08, 0.10), vec3(0.32, 0.34, 0.38), uLightTheme),
    mix(vec3(0.30, 0.34, 0.42), vec3(0.70, 0.74, 0.80), uLightTheme),
    N.y * 0.5 + 0.5
  );
  vec3 ambient = kD_env * albedo * hemi + F_env * envSpec * mix(1.0, 0.35, rough);

  vec3 color = (ambient + Lo) * uLightExposure + emissive;
  if (uSelected > 0.5) {
    float selRim = pow(1.0 - NdotV, 2.2);
    color += vec3(0.22, 0.56, 1.0) * (0.14 + selRim * 0.85);
  }

  color = acesToneMap(color);
  color = pow(color, vec3(1.0 / 2.2));

  float alpha = uBaseColor.a * texel.a;
  if (alpha < 0.99 && uMode == 0) {
    alpha = clamp(alpha + pow(1.0 - NdotV, 2.8) * 0.55, 0.18, 0.96);
  }
  gl_FragColor = vec4(color, alpha);
}
`;

const WIRE_VS = `
precision highp float;
attribute vec3 aPos;
uniform mat4 uProj;
uniform mat4 uView;
uniform mat4 uModel;
void main() {
  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
  gl_Position.z -= 0.0004 * gl_Position.w;
}
`;

const WIRE_FS = `
precision highp float;
uniform vec4 uColor;
void main() {
  gl_FragColor = uColor;
}
`;

const FLOOR_VS = `
precision highp float;
attribute vec2 aQuad;
uniform mat4 uProj;
uniform mat4 uView;
uniform float uFloorY;
uniform float uExtent;
uniform vec2 uCenterXZ;
varying vec2 vLocalXZ;
void main() {
  vec2 xz = uCenterXZ + aQuad * uExtent;
  vLocalXZ = aQuad * uExtent;
  gl_Position = uProj * uView * vec4(xz.x, uFloorY, xz.y, 1.0);
}
`;

const FLOOR_FS = `
precision highp float;
varying vec2 vLocalXZ;
uniform float uRadius;
uniform float uLightTheme;
void main() {
  float dist = length(vLocalXZ);
  float normDist = dist / max(uRadius, 0.02);

  float shadow = exp(-normDist * normDist * 1.55) * mix(0.58, 0.24, uLightTheme);

  float stepSize = max(uRadius * 0.42, 0.02);
  vec2 g = abs(fract(vLocalXZ / stepSize - 0.5) - 0.5) / 0.024;
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float fade = clamp(1.0 - normDist / 3.5, 0.0, 1.0);
  fade = fade * fade;

  vec3 gridCol = mix(vec3(0.45, 0.56, 0.72), vec3(0.25, 0.32, 0.42), uLightTheme);
  float gridAlpha = line * fade * mix(0.20, 0.14, uLightTheme);

  vec3 shadowCol = vec3(0.0, 0.0, 0.02);
  float outAlpha = clamp(shadow + gridAlpha, 0.0, 0.74);
  vec3 outCol = mix(shadowCol, gridCol, gridAlpha / max(outAlpha, 0.0001));
  if (outAlpha < 0.004) discard;
  gl_FragColor = vec4(outCol, outAlpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'Shader compile error';
    gl.deleteShader(sh);
    throw new Error(log);
  }
  return sh;
}

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Unable to allocate WebGL program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'Program link error';
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

function buildWireIndices(triIndices: Uint32Array): Uint32Array {
  const edges = new Uint32Array(triIndices.length * 2);
  let k = 0;
  for (let i = 0; i + 2 < triIndices.length; i += 3) {
    const a = triIndices[i];
    const b = triIndices[i + 1];
    const c = triIndices[i + 2];
    edges[k++] = a; edges[k++] = b;
    edges[k++] = b; edges[k++] = c;
    edges[k++] = c; edges[k++] = a;
  }
  return edges;
}

function rayIntersectsAabb(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  min: [number, number, number],
  max: [number, number, number],
): boolean {
  let tmin = -Infinity;
  let tmax = Infinity;
  const invX = Math.abs(dx) > 1e-8 ? 1 / dx : Infinity;
  const tx1 = (min[0] - ox) * invX;
  const tx2 = (max[0] - ox) * invX;
  tmin = Math.max(tmin, Math.min(tx1, tx2));
  tmax = Math.min(tmax, Math.max(tx1, tx2));

  const invY = Math.abs(dy) > 1e-8 ? 1 / dy : Infinity;
  const ty1 = (min[1] - oy) * invY;
  const ty2 = (max[1] - oy) * invY;
  tmin = Math.max(tmin, Math.min(ty1, ty2));
  tmax = Math.min(tmax, Math.max(ty1, ty2));

  const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : Infinity;
  const tz1 = (min[2] - oz) * invZ;
  const tz2 = (max[2] - oz) * invZ;
  tmin = Math.max(tmin, Math.min(tz1, tz2));
  tmax = Math.min(tmax, Math.max(tz1, tz2));

  return tmax >= Math.max(0, tmin);
}

function rayIntersectTriangle(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  v0x: number, v0y: number, v0z: number,
  v1x: number, v1y: number, v1z: number,
  v2x: number, v2y: number, v2z: number,
): number {
  const e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
  const e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;
  const hx = dy * e2z - dz * e2y;
  const hy = dz * e2x - dx * e2z;
  const hz = dx * e2y - dy * e2x;
  const a = e1x * hx + e1y * hy + e1z * hz;
  if (a > -1e-7 && a < 1e-7) return -1;
  const f = 1.0 / a;
  const sx = ox - v0x, sy = oy - v0y, sz = oz - v0z;
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0.0 || u > 1.0) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = f * (dx * qx + dy * qy + dz * qz);
  if (v < 0.0 || u + v > 1.0) return -1;
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t > 1e-5 ? t : -1;
}

export class GlbViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly gizmoCanvas: HTMLCanvasElement | null;
  private readonly gl: WebGLRenderingContext;
  private readonly supportsUint32: boolean;

  private readonly pbrProg: WebGLProgram;
  private readonly wireProg: WebGLProgram;
  private readonly floorProg: WebGLProgram;
  private readonly floorQuadBuf: WebGLBuffer;
  private readonly whiteTex: WebGLTexture;

  private gpuPrims: GpuPrimitive[] = [];
  private gpuTextures: Array<WebGLTexture | null> = [];
  private hiddenParts = new Set<string>();
  private selectedPart: string | null = null;
  private modelCenter: [number, number, number] = [0, 0, 0];
  private modelRadius = 1;
  private modelMinY = -0.5;
  private hasModel = false;

  // Smooth inertial orbit camera
  private yaw = 0.65;
  private pitch = 0.28;
  private distance = 2.8;
  private targetYaw = 0.65;
  private targetPitch = 0.28;
  private targetDistance = 2.8;
  private panOffset: [number, number, number] = [0, 0, 0];
  private targetPanOffset: [number, number, number] = [0, 0, 0];

  private shadingMode: ViewportShadingMode = 'studio';
  private lightingPreset: ViewportLightingPreset = 'studio';
  private lightExposure = 1.0;
  private autoSpin = false;
  private dragging: 'orbit' | 'pan' | null = null;
  private downPointerX = 0;
  private downPointerY = 0;
  private downPointerMs = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private fpsSamples = 0;
  private fpsWindowStart = 0;
  private lastReportedFps = 0;
  private destroyed = false;
  private readonly onStats?: (stats: { fps: number; triangles: number }) => void;
  private readonly onSelectPart?: (partName: string | null) => void;
  private currentTriangles = 0;
  private readonly resizeObserver: ResizeObserver | null;

  constructor(
    canvas: HTMLCanvasElement,
    options?: {
      gizmoCanvas?: HTMLCanvasElement | null;
      onStats?: (stats: { fps: number; triangles: number }) => void;
      onSelectPart?: (partName: string | null) => void;
    },
  ) {
    this.canvas = canvas;
    this.gizmoCanvas = options?.gizmoCanvas ?? null;
    this.onStats = options?.onStats;
    this.onSelectPart = options?.onSelectPart;

    const attrs: WebGLContextAttributes = {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    };
    const gl2 = canvas.getContext('webgl2', attrs);
    const gl = gl2 ?? canvas.getContext('webgl', attrs);
    if (!gl) {
      throw new Error('WebGL unavailable');
    }
    this.gl = gl;
    this.supportsUint32 = Boolean(gl2) || Boolean(gl.getExtension('OES_element_index_uint'));

    this.pbrProg = linkProgram(gl, PBR_VS, PBR_FS);
    this.wireProg = linkProgram(gl, WIRE_VS, WIRE_FS);
    this.floorProg = linkProgram(gl, FLOOR_VS, FLOOR_FS);

    const floorBuf = gl.createBuffer();
    if (!floorBuf) throw new Error('Unable to create floor buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, floorBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.floorQuadBuf = floorBuf;

    const wt = gl.createTexture();
    if (!wt) throw new Error('Unable to allocate fallback texture');
    gl.bindTexture(gl.TEXTURE_2D, wt);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    );
    this.whiteTex = wt;

    this.bindInputListeners();
    this.bindGizmoListeners();
    this.resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.requestRender())
        : null;
    this.resizeObserver?.observe(canvas);
  }

  private bindInputListeners(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      this.dragging = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      this.downPointerX = e.clientX;
      this.downPointerY = e.clientY;
      this.downPointerMs = performance.now();
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.autoSpin = false;
      this.requestRender();
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      if (this.dragging === 'orbit') {
        this.targetYaw -= dx * 0.0085;
        this.targetPitch = Math.max(-1.42, Math.min(1.42, this.targetPitch + dy * 0.0075));
      } else {
        const panScale = this.targetDistance * 0.0016;
        const cosY = Math.cos(this.yaw);
        const sinY = Math.sin(this.yaw);
        this.targetPanOffset[0] -= dx * cosY * panScale;
        this.targetPanOffset[2] += dx * sinY * panScale;
        this.targetPanOffset[1] += dy * panScale;
      }
      this.requestRender();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      const wasOrbit = this.dragging === 'orbit';
      this.dragging = null;
      if (c.hasPointerCapture(e.pointerId)) {
        c.releasePointerCapture(e.pointerId);
      }
      if (
        wasOrbit &&
        e.type === 'pointerup' &&
        Math.hypot(e.clientX - this.downPointerX, e.clientY - this.downPointerY) < 5 &&
        performance.now() - this.downPointerMs < 350
      ) {
        const picked = this.pickPartAt(e.clientX, e.clientY);
        const nextSel = picked && picked === this.selectedPart ? null : picked;
        this.selectedPart = nextSel;
        this.onSelectPart?.(nextSel);
        this.requestRender();
      }
    };
    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', endDrag);

    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(e.deltaY * 0.0014);
        const minDist = this.modelRadius * 1.1;
        const maxDist = this.modelRadius * 7.5;
        this.targetDistance = Math.max(minDist, Math.min(maxDist, this.targetDistance * factor));
        this.requestRender();
      },
      { passive: false },
    );

    c.addEventListener('dblclick', () => {
      this.setCameraPreset('iso');
    });
  }

  private bindGizmoListeners(): void {
    const gc = this.gizmoCanvas;
    if (!gc) return;
    gc.addEventListener('click', (e) => {
      const rect = gc.getBoundingClientRect();
      const cx = rect.width * 0.5;
      const cy = rect.height * 0.5;
      const mx = e.clientX - rect.left - cx;
      const my = e.clientY - rect.top - cy;
      // Pick closest projected axis handle
      const axes: Array<{ preset: ViewportCameraPreset; v: [number, number, number] }> = [
        { preset: 'side', v: [1, 0, 0] },
        { preset: 'top', v: [0, 1, 0] },
        { preset: 'front', v: [0, 0, 1] },
        { preset: 'back', v: [0, 0, -1] },
      ];
      const view = this.computeViewMatrix();
      let best: ViewportCameraPreset = 'iso';
      let bestDist = 18;
      const scale = rect.width * 0.34;
      for (const a of axes) {
        const px = (view[0] * a.v[0] + view[4] * a.v[1] + view[8] * a.v[2]) * scale;
        const py = -(view[1] * a.v[0] + view[5] * a.v[1] + view[9] * a.v[2]) * scale;
        const d = Math.hypot(mx - px, my - py);
        if (d < bestDist) {
          bestDist = d;
          best = a.preset;
        }
      }
      this.setCameraPreset(best);
    });
  }

  setShadingMode(mode: ViewportShadingMode): void {
    this.shadingMode = mode;
    this.requestRender();
  }

  getShadingMode(): ViewportShadingMode {
    return this.shadingMode;
  }

  setLightingPreset(preset: ViewportLightingPreset): void {
    this.lightingPreset = preset;
    this.requestRender();
  }

  getLightingPreset(): ViewportLightingPreset {
    return this.lightingPreset;
  }

  setLightExposure(exposure: number): void {
    this.lightExposure = Math.max(0.35, Math.min(2.2, exposure));
    this.requestRender();
  }

  setAutoSpin(enabled: boolean): void {
    this.autoSpin = enabled;
    this.requestRender();
  }

  getAutoSpin(): boolean {
    return this.autoSpin;
  }

  setPartVisible(partName: string, visible: boolean): void {
    if (visible) {
      this.hiddenParts.delete(partName);
    } else {
      this.hiddenParts.add(partName);
    }
    this.requestRender();
  }

  isPartVisible(partName: string): boolean {
    return !this.hiddenParts.has(partName);
  }

  setSelectedPart(partName: string | null): void {
    this.selectedPart = partName;
    this.requestRender();
  }

  getSelectedPart(): string | null {
    return this.selectedPart;
  }

  setCameraPreset(preset: ViewportCameraPreset): void {
    this.autoSpin = false;
    this.targetPanOffset = [0, 0, 0];
    this.targetDistance = this.modelRadius * 2.65;
    if (preset === 'front') {
      this.targetYaw = 0;
      this.targetPitch = 0.08;
    } else if (preset === 'back') {
      this.targetYaw = Math.PI;
      this.targetPitch = 0.1;
    } else if (preset === 'side') {
      this.targetYaw = Math.PI * 0.5;
      this.targetPitch = 0.08;
    } else if (preset === 'top') {
      this.targetYaw = 0.01;
      this.targetPitch = 1.38;
    } else {
      this.targetYaw = 0.62;
      this.targetPitch = 0.28;
    }
    this.requestRender();
  }

  resetCamera(): void {
    this.setCameraPreset('iso');
  }

  private decodeAndUploadTextures(images: ParsedTextureImage[]): void {
    const gl = this.gl;
    this.clearGpuTextures();
    this.gpuTextures = images.map(() => null);

    images.forEach((img, idx) => {
      if (!img.bytes || img.bytes.byteLength === 0) return;
      const copy = new Uint8Array(img.bytes.byteLength);
      copy.set(img.bytes);
      const blob = new Blob([copy.buffer], { type: img.mimeType || 'image/png' });
      const uploadBitmap = (source: ImageBitmap | HTMLImageElement) => {
        if (this.destroyed) return;
        const tex = gl.createTexture();
        if (!tex) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this.gpuTextures[idx] = tex;
        this.requestRender();
      };

      if (typeof createImageBitmap === 'function') {
        void createImageBitmap(blob)
          .then((bmp) => {
            uploadBitmap(bmp);
            bmp.close?.();
          })
          .catch(() => undefined);
      } else {
        const url = URL.createObjectURL(blob);
        const el = new Image();
        el.onload = () => {
          uploadBitmap(el);
          URL.revokeObjectURL(url);
        };
        el.onerror = () => URL.revokeObjectURL(url);
        el.src = url;
      }
    });
  }

  loadGlb(buffer: ArrayBuffer, preserveCamera = true): GlbLoadStats {
    const parsed = parseGlb(buffer);
    this.clearGpuPrimitives();
    this.decodeAndUploadTextures(parsed.images);

    const gl = this.gl;
    for (const prim of parsed.primitives) {
      const posBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, prim.positions, gl.STATIC_DRAW);

      const normBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.bufferData(gl.ARRAY_BUFFER, prim.normals, gl.STATIC_DRAW);

      const uvBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.bufferData(gl.ARRAY_BUFFER, prim.uvs, gl.STATIC_DRAW);

      const maxIdx = prim.positions.length / 3;
      const useUint32 = maxIdx > 65535 && this.supportsUint32;
      const idxBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        useUint32 ? prim.indices : new Uint16Array(prim.indices),
        gl.STATIC_DRAW,
      );

      let wireBuf: WebGLBuffer | null = null;
      let wireCount = 0;
      if (prim.indices.length <= 180_000) {
        const wireIdx = buildWireIndices(prim.indices);
        wireBuf = gl.createBuffer();
        if (wireBuf) {
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireBuf);
          gl.bufferData(
            gl.ELEMENT_ARRAY_BUFFER,
            useUint32 ? wireIdx : new Uint16Array(wireIdx),
            gl.STATIC_DRAW,
          );
          wireCount = wireIdx.length;
        }
      }

      // Compute world-space positions & AABB for fast CPU ray-triangle part picking
      const worldPositions = new Float32Array(prim.positions.length);
      const aabbMin: [number, number, number] = [Infinity, Infinity, Infinity];
      const aabbMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      const wm = prim.worldMatrix;
      for (let i = 0; i < prim.positions.length; i += 3) {
        const x = prim.positions[i];
        const y = prim.positions[i + 1];
        const z = prim.positions[i + 2];
        const wx = wm[0] * x + wm[4] * y + wm[8] * z + wm[12];
        const wy = wm[1] * x + wm[5] * y + wm[9] * z + wm[13];
        const wz = wm[2] * x + wm[6] * y + wm[10] * z + wm[14];
        worldPositions[i] = wx;
        worldPositions[i + 1] = wy;
        worldPositions[i + 2] = wz;
        if (wx < aabbMin[0]) aabbMin[0] = wx;
        if (wy < aabbMin[1]) aabbMin[1] = wy;
        if (wz < aabbMin[2]) aabbMin[2] = wz;
        if (wx > aabbMax[0]) aabbMax[0] = wx;
        if (wy > aabbMax[1]) aabbMax[1] = wy;
        if (wz > aabbMax[2]) aabbMax[2] = wz;
      }

      this.gpuPrims.push({
        partName: prim.partName,
        posBuf,
        normBuf,
        uvBuf,
        hasUvs: prim.hasUvs,
        idxBuf,
        wireBuf,
        indexCount: prim.indices.length,
        wireCount,
        indexType: useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
        material: prim.material,
        worldMatrix: prim.worldMatrix,
        normalMatrix: prim.normalMatrix,
        worldPositions,
        indices: prim.indices,
        aabbMin,
        aabbMax,
      });
    }

    const firstLoad = !this.hasModel;
    this.hasModel = true;
    this.modelCenter = parsed.center;
    this.modelRadius = parsed.radius;
    this.modelMinY = parsed.min[1];
    this.currentTriangles = parsed.triangles;

    // Keep visibility flags across hot rebuilds
    const parts = parsed.parts.map((p) => ({
      ...p,
      visible: !this.hiddenParts.has(p.name),
    }));

    if (firstLoad || !preserveCamera) {
      this.yaw = 0.62;
      this.pitch = 0.28;
      this.distance = parsed.radius * 2.65;
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
      this.targetDistance = this.distance;
      this.panOffset = [0, 0, 0];
      this.targetPanOffset = [0, 0, 0];
    }

    const dimsMm: [number, number, number] = [
      Math.round((parsed.max[0] - parsed.min[0]) * 1000),
      Math.round((parsed.max[2] - parsed.min[2]) * 1000),
      Math.round((parsed.max[1] - parsed.min[1]) * 1000),
    ];

    this.requestRender();
    return {
      triangles: parsed.triangles,
      meshes: parsed.primitives.length,
      materials: parsed.materialCount,
      bytes: buffer.byteLength,
      dimensionsMm: dimsMm,
      parts,
    };
  }

  pickPartAt(clientX: number, clientY: number): string | null {
    if (!this.hasModel || this.gpuPrims.length === 0) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const aspect = rect.width / rect.height;
    const tanHalfFov = Math.tan(((38 * Math.PI) / 180) * 0.5);

    const target: [number, number, number] = [
      this.modelCenter[0] + this.panOffset[0],
      this.modelCenter[1] + this.panOffset[1],
      this.modelCenter[2] + this.panOffset[2],
    ];
    const cosP = Math.cos(this.pitch);
    const ox = target[0] + Math.sin(this.yaw) * cosP * this.distance;
    const oy = target[1] + Math.sin(this.pitch) * this.distance;
    const oz = target[2] + Math.cos(this.yaw) * cosP * this.distance;

    // Camera orthonormal basis (forward, right, up)
    let fx = target[0] - ox, fy = target[1] - oy, fz = target[2] - oz;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;

    // right = normalize(cross(forward, worldUp(0,1,0))) = (-fz, 0, fx)
    let rx = -fz;
    const ry = 0;
    let rz = fx;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; rz /= rl;

    // camUp = cross(right, forward)
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    let dx = fx + rx * (ndcX * aspect * tanHalfFov) + ux * (ndcY * tanHalfFov);
    let dy = fy + ry * (ndcX * aspect * tanHalfFov) + uy * (ndcY * tanHalfFov);
    let dz = fz + rz * (ndcX * aspect * tanHalfFov) + uz * (ndcY * tanHalfFov);
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;

    let bestT = Infinity;
    let bestPart: string | null = null;
    for (const p of this.gpuPrims) {
      if (this.hiddenParts.has(p.partName)) continue;
      if (!rayIntersectsAabb(ox, oy, oz, dx, dy, dz, p.aabbMin, p.aabbMax)) continue;
      const wp = p.worldPositions;
      const idx = p.indices;
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const i0 = idx[i] * 3;
        const i1 = idx[i + 1] * 3;
        const i2 = idx[i + 2] * 3;
        const t = rayIntersectTriangle(
          ox, oy, oz, dx, dy, dz,
          wp[i0], wp[i0 + 1], wp[i0 + 2],
          wp[i1], wp[i1 + 1], wp[i1 + 2],
          wp[i2], wp[i2 + 1], wp[i2 + 2],
        );
        if (t > 0 && t < bestT) {
          bestT = t;
          bestPart = p.partName;
        }
      }
    }
    return bestPart;
  }

  requestRender(): void {
    if (this.destroyed || this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame((ts) => this.tick(ts));
  }

  private computeViewMatrix(): Float32Array {
    const target: [number, number, number] = [
      this.modelCenter[0] + this.panOffset[0],
      this.modelCenter[1] + this.panOffset[1],
      this.modelCenter[2] + this.panOffset[2],
    ];
    const cosP = Math.cos(this.pitch);
    const eye: [number, number, number] = [
      target[0] + Math.sin(this.yaw) * cosP * this.distance,
      target[1] + Math.sin(this.pitch) * this.distance,
      target[2] + Math.cos(this.yaw) * cosP * this.distance,
    ];
    return mat4LookAt(eye, target, [0, 1, 0]);
  }

  private drawAxisGizmo(view: Float32Array): void {
    const gc = this.gizmoCanvas;
    if (!gc) return;
    const ctx = gc.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(48, gc.clientWidth || 68);
    const px = Math.round(size * dpr);
    if (gc.width !== px || gc.height !== px) {
      gc.width = px;
      gc.height = px;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const rad = size * 0.34;
    const isLight = document.documentElement.dataset.hi0Theme === 'light';

    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? 'rgba(255,255,255,0.72)' : 'rgba(15,20,30,0.62)';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const axes: Array<{ label: string; color: string; v: [number, number, number] }> = [
      { label: 'X', color: '#ef4444', v: [1, 0, 0] },
      { label: 'Y', color: '#22c55e', v: [0, 1, 0] },
      { label: 'Z', color: '#3b82f6', v: [0, 0, 1] },
    ];
    const proj = axes
      .map((a) => {
        const vx = view[0] * a.v[0] + view[4] * a.v[1] + view[8] * a.v[2];
        const vy = view[1] * a.v[0] + view[5] * a.v[1] + view[9] * a.v[2];
        const vz = view[2] * a.v[0] + view[6] * a.v[1] + view[10] * a.v[2];
        return { ...a, x: cx + vx * rad, y: cy - vy * rad, z: vz };
      })
      .sort((a, b) => a.z - b.z);

    for (const a of proj) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(a.x, a.y);
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(a.x, a.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = a.color;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 8.5px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(a.label, a.x, a.y + 0.5);
    }
  }

  private tick(nowMs: number): void {
    this.rafId = null;
    if (this.destroyed) return;

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.autoSpin && !this.dragging) {
      this.targetYaw += dt * 0.42;
    }

    const damp = 1 - Math.exp(-dt * 16);
    this.yaw += (this.targetYaw - this.yaw) * damp;
    this.pitch += (this.targetPitch - this.pitch) * damp;
    this.distance += (this.targetDistance - this.distance) * damp;
    this.panOffset[0] += (this.targetPanOffset[0] - this.panOffset[0]) * damp;
    this.panOffset[1] += (this.targetPanOffset[1] - this.panOffset[1]) * damp;
    this.panOffset[2] += (this.targetPanOffset[2] - this.panOffset[2]) * damp;

    this.drawFrame();

    this.fpsSamples += 1;
    if (this.fpsWindowStart === 0) {
      this.fpsWindowStart = nowMs;
    } else if (nowMs - this.fpsWindowStart >= 450) {
      const fps = Math.round((this.fpsSamples * 1000) / (nowMs - this.fpsWindowStart));
      this.fpsSamples = 0;
      this.fpsWindowStart = nowMs;
      if (fps !== this.lastReportedFps) {
        this.lastReportedFps = fps;
        this.onStats?.({ fps, triangles: this.currentTriangles });
      }
    }

    const stillMoving =
      this.autoSpin ||
      this.dragging !== null ||
      Math.abs(this.targetYaw - this.yaw) > 0.0005 ||
      Math.abs(this.targetPitch - this.pitch) > 0.0005 ||
      Math.abs(this.targetDistance - this.distance) > 0.0005 * this.modelRadius ||
      Math.hypot(
        this.targetPanOffset[0] - this.panOffset[0],
        this.targetPanOffset[1] - this.panOffset[1],
        this.targetPanOffset[2] - this.panOffset[2],
      ) > 0.0005 * this.modelRadius;

    if (stillMoving) {
      this.rafId = window.requestAnimationFrame((ts) => this.tick(ts));
    } else {
      this.fpsSamples = 0;
      this.fpsWindowStart = 0;
    }
  }

  private drawFrame(): void {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, this.canvas.clientWidth || 640);
    const cssH = Math.max(1, this.canvas.clientHeight || 400);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const isLight = document.documentElement.dataset.hi0Theme === 'light';
    gl.viewport(0, 0, w, h);
    if (isLight || this.lightingPreset === 'daylight') {
      gl.clearColor(0.935, 0.945, 0.965, 1.0);
    } else if (this.lightingPreset === 'warm') {
      gl.clearColor(0.075, 0.062, 0.055, 1.0);
    } else if (this.lightingPreset === 'rim') {
      gl.clearColor(0.035, 0.045, 0.068, 1.0);
    } else {
      gl.clearColor(0.055, 0.068, 0.095, 1.0);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    const target: [number, number, number] = [
      this.modelCenter[0] + this.panOffset[0],
      this.modelCenter[1] + this.panOffset[1],
      this.modelCenter[2] + this.panOffset[2],
    ];
    const cosP = Math.cos(this.pitch);
    const eye: [number, number, number] = [
      target[0] + Math.sin(this.yaw) * cosP * this.distance,
      target[1] + Math.sin(this.pitch) * this.distance,
      target[2] + Math.cos(this.yaw) * cosP * this.distance,
    ];
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    this.drawAxisGizmo(view);

    if (!this.hasModel || this.gpuPrims.length === 0) return;

    const proj = mat4Perspective(
      (38 * Math.PI) / 180,
      w / h,
      this.modelRadius * 0.03,
      this.modelRadius * 45,
    );
    const effectiveLight = isLight || this.lightingPreset === 'daylight' ? 1.0 : 0.0;

    // 1. Studio floor grid + soft radial contact shadow
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.floorProg);
    const aQuad = gl.getAttribLocation(this.floorProg, 'aQuad');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorQuadBuf);
    gl.enableVertexAttribArray(aQuad);
    gl.vertexAttribPointer(aQuad, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.floorProg, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.floorProg, 'uView'), false, view);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uFloorY'), this.modelMinY - this.modelRadius * 0.004);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uExtent'), this.modelRadius * 4.5);
    gl.uniform2f(gl.getUniformLocation(this.floorProg, 'uCenterXZ'), this.modelCenter[0], this.modelCenter[2]);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uRadius'), this.modelRadius);
    gl.uniform1f(gl.getUniformLocation(this.floorProg, 'uLightTheme'), effectiveLight);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(aQuad);
    gl.depthMask(true);

    // 2. Opaque PBR pass, then translucent optical/frosted pass
    const modeInt = this.shadingMode === 'clay' ? 1 : this.shadingMode === 'wire' ? 2 : 0;
    const rigInt =
      this.lightingPreset === 'warm'
        ? 1
        : this.lightingPreset === 'rim'
          ? 2
          : this.lightingPreset === 'daylight'
            ? 3
            : 0;

    gl.useProgram(this.pbrProg);
    const aPos = gl.getAttribLocation(this.pbrProg, 'aPos');
    const aNorm = gl.getAttribLocation(this.pbrProg, 'aNorm');
    const aUv = gl.getAttribLocation(this.pbrProg, 'aUv');
    const uProj = gl.getUniformLocation(this.pbrProg, 'uProj');
    const uView = gl.getUniformLocation(this.pbrProg, 'uView');
    const uModel = gl.getUniformLocation(this.pbrProg, 'uModel');
    const uNormalMat = gl.getUniformLocation(this.pbrProg, 'uNormalMat');
    const uCamPos = gl.getUniformLocation(this.pbrProg, 'uCamPos');
    const uBaseColor = gl.getUniformLocation(this.pbrProg, 'uBaseColor');
    const uMetallic = gl.getUniformLocation(this.pbrProg, 'uMetallic');
    const uRoughness = gl.getUniformLocation(this.pbrProg, 'uRoughness');
    const uEmissive = gl.getUniformLocation(this.pbrProg, 'uEmissive');
    const uMode = gl.getUniformLocation(this.pbrProg, 'uMode');
    const uLightRig = gl.getUniformLocation(this.pbrProg, 'uLightRig');
    const uLightExposure = gl.getUniformLocation(this.pbrProg, 'uLightExposure');
    const uLightTheme = gl.getUniformLocation(this.pbrProg, 'uLightTheme');
    const uHasTex = gl.getUniformLocation(this.pbrProg, 'uHasTex');
    const uSelected = gl.getUniformLocation(this.pbrProg, 'uSelected');
    const uBaseTex = gl.getUniformLocation(this.pbrProg, 'uBaseTex');

    gl.uniformMatrix4fv(uProj, false, proj);
    gl.uniformMatrix4fv(uView, false, view);
    gl.uniform3f(uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform1i(uMode, modeInt);
    gl.uniform1i(uLightRig, rigInt);
    gl.uniform1f(uLightExposure, this.lightExposure);
    gl.uniform1f(uLightTheme, effectiveLight);
    gl.uniform1i(uBaseTex, 0);

    const drawList = (transparentPass: boolean) => {
      if (transparentPass) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      for (const p of this.gpuPrims) {
        if (this.hiddenParts.has(p.partName)) continue;
        const isBlend = p.material.blend && modeInt === 0;
        if (isBlend !== transparentPass) continue;

        if (p.material.doubleSided || isBlend) {
          gl.disable(gl.CULL_FACE);
        } else {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
        }

        const texObj =
          p.hasUvs && p.material.baseColorTexIdx !== null
            ? this.gpuTextures[p.material.baseColorTexIdx] ?? null
            : null;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texObj ?? this.whiteTex);
        gl.uniform1f(uHasTex, texObj ? 1.0 : 0.0);
        gl.uniform1f(uSelected, this.selectedPart === p.partName ? 1.0 : 0.0);

        gl.uniformMatrix4fv(uModel, false, p.worldMatrix);
        gl.uniformMatrix3fv(uNormalMat, false, p.normalMatrix);
        gl.uniform4fv(uBaseColor, p.material.baseColor);
        gl.uniform1f(uMetallic, p.material.metallic);
        gl.uniform1f(uRoughness, p.material.roughness);
        gl.uniform3fv(uEmissive, p.material.emissive);

        gl.bindBuffer(gl.ARRAY_BUFFER, p.posBuf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, p.normBuf);
        gl.enableVertexAttribArray(aNorm);
        gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

        if (aUv >= 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, p.uvBuf);
          gl.enableVertexAttribArray(aUv);
          gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
        }

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.idxBuf);
        gl.drawElements(gl.TRIANGLES, p.indexCount, p.indexType, 0);
      }
    };

    drawList(false);
    drawList(true);
    gl.depthMask(true);
    gl.disableVertexAttribArray(aPos);
    gl.disableVertexAttribArray(aNorm);
    if (aUv >= 0) gl.disableVertexAttribArray(aUv);

    // 3. Optional crisp wireframe pass
    if (this.shadingMode === 'wire') {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.wireProg);
      const wPos = gl.getAttribLocation(this.wireProg, 'aPos');
      gl.uniformMatrix4fv(gl.getUniformLocation(this.wireProg, 'uProj'), false, proj);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.wireProg, 'uView'), false, view);
      gl.uniform4f(gl.getUniformLocation(this.wireProg, 'uColor'), 0.46, 0.74, 1.0, 0.5);
      const wModel = gl.getUniformLocation(this.wireProg, 'uModel');
      for (const p of this.gpuPrims) {
        if (this.hiddenParts.has(p.partName) || !p.wireBuf || p.wireCount === 0) continue;
        gl.uniformMatrix4fv(wModel, false, p.worldMatrix);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.posBuf);
        gl.enableVertexAttribArray(wPos);
        gl.vertexAttribPointer(wPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.wireBuf);
        gl.drawElements(gl.LINES, p.wireCount, p.indexType, 0);
      }
      gl.disableVertexAttribArray(wPos);
    }
  }

  private clearGpuTextures(): void {
    const gl = this.gl;
    for (const tex of this.gpuTextures) {
      if (tex) gl.deleteTexture(tex);
    }
    this.gpuTextures = [];
  }

  private clearGpuPrimitives(): void {
    const gl = this.gl;
    for (const p of this.gpuPrims) {
      gl.deleteBuffer(p.posBuf);
      gl.deleteBuffer(p.normBuf);
      gl.deleteBuffer(p.uvBuf);
      gl.deleteBuffer(p.idxBuf);
      if (p.wireBuf) gl.deleteBuffer(p.wireBuf);
    }
    this.gpuPrims = [];
  }

  destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.clearGpuPrimitives();
    this.clearGpuTextures();
    this.gl.deleteTexture(this.whiteTex);
    this.gl.deleteBuffer(this.floorQuadBuf);
    this.gl.deleteProgram(this.pbrProg);
    this.gl.deleteProgram(this.wireProg);
    this.gl.deleteProgram(this.floorProg);
  }
}
