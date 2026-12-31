import * as THREE from 'three';
import {
  DALAT_LAKES,
  DALAT_ROADS,
  elevationMetersToWorldY,
  latLngToWorld,
  sampleDrapeWorldY,
} from '../data/dalatGeodata';
import { TimeOfDay } from '../types';

export interface WaterAndRoadsResult {
  group: THREE.Group;
  update: (elapsed: number) => void;
  setTimeOfDay: (mode: TimeOfDay) => void;
  dispose: () => void;
}

export interface RoundaboutDef {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius: number;
}

export const DALAT_ROUNDABOUTS: RoundaboutDef[] = [
  {
    id: 'cho-da-lat',
    name: 'Bùng binh Chợ Đà Lạt / Cầu Ông Đạo',
    lat: 11.9403,
    lng: 108.4383,
    radius: 1.65,
  },
  {
    id: 'thuy-ta',
    name: 'Bùng binh Thủy Tạ',
    lat: 11.9467,
    lng: 108.4357,
    radius: 1.55,
  },
  {
    id: 'nga-nam-dai-hoc',
    name: 'Ngã Năm Đại Học',
    lat: 11.9488,
    lng: 108.4445,
    radius: 1.75,
  },
  {
    id: 'kim-cuc',
    name: 'Vòng xoay Kim Cúc',
    lat: 11.9377,
    lng: 108.4545,
    radius: 1.85,
  },
];

interface WaterPalette {
  shallow: string;
  deep: string;
  glint: string;
  sky: string;
  sunDir: [number, number, number];
}

const WATER_PALETTES: Record<TimeOfDay, WaterPalette> = {
  dawn: {
    shallow: '#4ca6b8',
    deep: '#1e5070',
    glint: '#ffd5b8',
    sky: '#f8be9c',
    sunDir: [0.78, 0.42, 0.46],
  },
  day: {
    shallow: '#38d3ec',
    deep: '#0e6191',
    glint: '#ffffff',
    sky: '#b5e3ff',
    sunDir: [0.49, 0.72, 0.49],
  },
  sunset: {
    shallow: '#5d7fa1',
    deep: '#1d3257',
    glint: '#ffaa75',
    sky: '#ff8a5c',
    sunDir: [-0.84, 0.34, 0.42],
  },
  night: {
    shallow: '#1c4466',
    deep: '#091a30',
    glint: '#7ec8ff',
    sky: '#1d3966',
    sunDir: [-0.52, 0.72, -0.46],
  },
};

function createRoadTexture(kind: 'highway' | 'urban' | 'alley'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (kind === 'highway') {
    // Obsidian outer casing borders
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, size, size);
    // Subtle curb inner edge
    ctx.fillStyle = '#64748b';
    ctx.fillRect(18, 0, size - 36, size);
    // Slate asphalt carriageway
    ctx.fillStyle = '#334155';
    ctx.fillRect(22, 0, size - 44, size);
    // Crisp dashed centerline (~50% duty cycle)
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(size / 2 - 3, 16, 6, 64);
  } else if (kind === 'urban') {
    // Dark casing borders
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, size, size);
    // Slate asphalt
    ctx.fillStyle = '#475569';
    ctx.fillRect(16, 0, size - 32, size);
    // Subtle muted center seam
    ctx.fillStyle = '#64748b';
    ctx.fillRect(size / 2 - 1, 0, 2, size);
  } else {
    // Alley casing & muted asphalt
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(14, 0, size - 28, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createRoundaboutTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Outer obsidian casing ring
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
  ctx.fill();

  // Outer concrete curb lip
  ctx.fillStyle = '#64748b';
  ctx.beginPath();
  ctx.arc(cx, cy, cx - 10, 0, Math.PI * 2);
  ctx.fill();

  // Slate asphalt carriageway ring
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(cx, cy, cx - 16, 0, Math.PI * 2);
  ctx.fill();

  // Crisp dashed circular lane guide
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 14]);
  ctx.beginPath();
  ctx.arc(cx, cy, cx * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner stone curb
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(cx, cy, cx * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // Lush central park / flowerbed island
  const islandGrad = ctx.createRadialGradient(cx - 8, cy - 8, 4, cx, cy, cx * 0.31);
  islandGrad.addColorStop(0, '#34d399');
  islandGrad.addColorStop(1, '#1e6b48');
  ctx.fillStyle = islandGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, cx * 0.31, 0, Math.PI * 2);
  ctx.fill();

  // Subtle floral center dot (Đà Lạt roundabout centerpiece)
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(cx, cy, cx * 0.08, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function pointInPoly2D(px: number, pz: number, poly: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].y;
    const xj = poly[j].x;
    const zj = poly[j].y;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function nearestPointOnPoly2D(
  px: number,
  pz: number,
  poly: THREE.Vector2[]
): { x: number; z: number; dist: number } {
  let bestDistSq = Infinity;
  let bestX = px;
  let bestZ = pz;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const abx = b.x - a.x;
    const abz = b.y - a.y;
    const lenSq = abx * abx + abz * abz;
    let t = lenSq > 1e-10 ? ((px - a.x) * abx + (pz - a.y) * abz) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + t * abx;
    const cz = a.y + t * abz;
    const dx = px - cx;
    const dz = pz - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestZ = cz;
    }
  }
  return { x: bestX, z: bestZ, dist: Math.sqrt(bestDistSq) };
}

/**
 * Builds a grid-triangulated lake surface conforming to any concave lake polygon
 * with true interior `aShoreDist` attribute (0.0 at shoreline -> 1.0 in deep interior).
 */
function buildLakeMeshGeometry(worldPts: Array<{ x: number; z: number }>): THREE.BufferGeometry {
  const curvePts = worldPts.map((p) => new THREE.Vector2(p.x, p.z));
  const spline = new THREE.SplineCurve([...curvePts, curvePts[0]]);
  const poly = spline.getPoints(64);
  poly.pop(); // remove duplicate closing vertex

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minZ) minZ = p.y;
    if (p.y > maxZ) maxZ = p.y;
  }

  const gridN = 28;
  const padX = (maxX - minX) * 0.04;
  const padZ = (maxZ - minZ) * 0.04;
  minX -= padX;
  maxX += padX;
  minZ -= padZ;
  maxZ += padZ;

  const stride = gridN + 1;
  const rawX = new Float32Array(stride * stride);
  const rawZ = new Float32Array(stride * stride);
  const inside = new Uint8Array(stride * stride);
  const dists = new Float32Array(stride * stride);
  let maxInteriorDist = 0.001;

  for (let iz = 0; iz <= gridN; iz++) {
    const z = minZ + (iz / gridN) * (maxZ - minZ);
    for (let ix = 0; ix <= gridN; ix++) {
      const x = minX + (ix / gridN) * (maxX - minX);
      const idx = iz * stride + ix;
      rawX[idx] = x;
      rawZ[idx] = z;
      if (pointInPoly2D(x, z, poly)) {
        inside[idx] = 1;
        const nearest = nearestPointOnPoly2D(x, z, poly);
        dists[idx] = nearest.dist;
        if (nearest.dist > maxInteriorDist) maxInteriorDist = nearest.dist;
      } else {
        inside[idx] = 0;
        dists[idx] = 0;
      }
    }
  }

  // Keep every cell that has at least 1 interior vertex; snap exterior vertices cleanly to shoreline
  const vertexMap = new Int32Array(stride * stride);
  vertexMap.fill(-1);
  const positions: number[] = [];
  const shoreAttr: number[] = [];
  const indices: number[] = [];

  const getVertIndex = (idx: number): number => {
    if (vertexMap[idx] !== -1) return vertexMap[idx];
    const x = rawX[idx];
    const z = rawZ[idx];
    let vx = x;
    let vz = z;
    let sd = 0;
    if (inside[idx]) {
      sd = Math.max(0, Math.min(1, dists[idx] / maxInteriorDist));
    } else {
      const nearest = nearestPointOnPoly2D(x, z, poly);
      vx = nearest.x;
      vz = nearest.z;
      sd = 0;
    }
    const vIdx = positions.length / 3;
    positions.push(vx, 0, vz);
    shoreAttr.push(sd);
    vertexMap[idx] = vIdx;
    return vIdx;
  };

  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (inside[a] || inside[b] || inside[c] || inside[d]) {
        const va = getVertIndex(a);
        const vb = getVertIndex(b);
        const vc = getVertIndex(c);
        const vd = getVertIndex(d);
        // Counter-clockwise winding when viewed from +Y -> upward normal (0, +1, 0)
        indices.push(va, vc, vb, vb, vc, vd);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('aShoreDist', new THREE.Float32BufferAttribute(shoreAttr, 1));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildRoundaboutGeometry(def: RoundaboutDef, clearance = 0.30): THREE.BufferGeometry {
  const center = latLngToWorld(def.lat, def.lng);
  const centerY = sampleDrapeWorldY(center.x, center.z, clearance);
  const radialSegs = 32;
  const rings = 3;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Center vertex
  positions.push(center.x, centerY, center.z);
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= rings; r++) {
    const frac = r / rings;
    const rad = def.radius * frac;
    for (let i = 0; i <= radialSegs; i++) {
      const angle = (i / radialSegs) * Math.PI * 2;
      const vx = center.x + Math.cos(angle) * rad;
      const vz = center.z + Math.sin(angle) * rad;
      const localY = sampleDrapeWorldY(vx, vz, clearance);
      const vy = Math.max(centerY, localY);
      positions.push(vx, vy, vz);
      uvs.push(0.5 + Math.cos(angle) * 0.5 * frac, 0.5 + Math.sin(angle) * 0.5 * frac);
    }
  }

  const ringStride = radialSegs + 1;
  // Center fan (CCW viewed from +Y -> normal +Y)
  for (let i = 0; i < radialSegs; i++) {
    indices.push(0, 1 + i + 1, 1 + i);
  }
  // Outer rings
  for (let r = 1; r < rings; r++) {
    const innerStart = 1 + (r - 1) * ringStride;
    const outerStart = 1 + r * ringStride;
    for (let i = 0; i < radialSegs; i++) {
      const a = innerStart + i;
      const b = a + 1;
      const c = outerStart + i;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export function buildWaterAndRoads(): WaterAndRoadsResult {
  const group = new THREE.Group();
  group.name = 'WaterAndRoads';

  const disposables: Array<{ dispose: () => void }> = [];
  const day = WATER_PALETTES.day;
  const uniforms = {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color(day.shallow) },
    uDeepColor: { value: new THREE.Color(day.deep) },
    uGlintColor: { value: new THREE.Color(day.glint) },
    uSkyColor: { value: new THREE.Color(day.sky) },
    uSunDir: { value: new THREE.Vector3(...day.sunDir).normalize() },
  };

  const waterMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    vertexShader: `
      attribute float aShoreDist;
      varying vec3 vWorldPos;
      varying float vShoreDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vShoreDist = aShoreDist;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uGlintColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;
      varying float vShoreDist;

      void main() {
        float t = uTime;
        float w1 = sin(vWorldPos.x * 0.95 + t * 1.15) * cos(vWorldPos.z * 0.85 - t * 0.72);
        float w2 = sin(vWorldPos.x * 2.1 - vWorldPos.z * 1.8 + t * 1.7);
        float ripple = 0.5 + 0.35 * w1 + 0.15 * w2;

        // Animated wave normal perturbation for Schlick Fresnel reflections & specular glint
        float nx = cos(vWorldPos.x * 1.25 + t * 1.1) * 0.065 + cos(vWorldPos.x * 2.6 - vWorldPos.z * 1.9 + t * 1.65) * 0.035;
        float nz = -sin(vWorldPos.z * 1.18 - t * 0.85) * 0.065 + sin(vWorldPos.x * 1.9 + vWorldPos.z * 2.4 - t * 1.45) * 0.035;
        vec3 N = normalize(vec3(nx, 1.0, nz));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float fresnel = 0.06 + 0.94 * pow(1.0 - max(dot(N, V), 0.0), 3.2);

        // Depth-aware base blend: shallow teal along shores -> rich deep lake center
        float depthT = smoothstep(0.05, 0.75, vShoreDist);
        vec3 waterBase = mix(uShallowColor, uDeepColor, clamp(depthT * 0.82 + (1.0 - ripple) * 0.18, 0.0, 1.0));

        // Subtle animated shoreline foam / ripple rim where vShoreDist < 0.22
        float shoreBand = 1.0 - smoothstep(0.0, 0.22, vShoreDist);
        float shorePulse = 0.65 + 0.35 * sin(vShoreDist * 42.0 - t * 2.2 + w1 * 1.5);
        vec3 shoreTint = mix(uShallowColor, vec3(0.88, 0.96, 1.0), 0.48 * shorePulse);
        vec3 col = mix(waterBase, shoreTint, shoreBand * 0.58);

        // Fresnel sky reflection + sun sparkle
        col = mix(col, uSkyColor, clamp(fresnel * 0.62, 0.0, 0.62));
        float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.75;
        float sparkle = pow(max(0.0, w1 * 0.6 + w2 * 0.4), 5.0) * 0.32;
        col = mix(col, uGlintColor, clamp(spec + sparkle, 0.0, 0.85));

        float alpha = mix(0.76, 0.93, smoothstep(0.0, 0.20, vShoreDist));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  disposables.push(waterMat);

  // Build water meshes for all real Đà Lạt lakes using interior-subdivided polygons
  for (const lake of DALAT_LAKES) {
    const worldPts = lake.points.map(([lat, lng]) => latLngToWorld(lat, lng));
    const waterGeom = buildLakeMeshGeometry(worldPts);
    const mesh = new THREE.Mesh(waterGeom, waterMat);
    mesh.position.y = elevationMetersToWorldY(lake.waterLevelM);
    mesh.name = `Lake_${lake.id}`;
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(waterGeom);
  }

  // Terrain-draped road network & Da Lat - Trai Mat cog railway
  const highwayTex = createRoadTexture('highway');
  const urbanTex = createRoadTexture('urban');
  const alleyTex = createRoadTexture('alley');
  const roundaboutTex = createRoundaboutTexture();
  if (highwayTex) disposables.push(highwayTex);
  if (urbanTex) disposables.push(urbanTex);
  if (alleyTex) disposables.push(alleyTex);
  if (roundaboutTex) disposables.push(roundaboutTex);

  const highwayMat = new THREE.MeshStandardMaterial({
    color: highwayTex ? '#ffffff' : '#334155',
    map: highwayTex,
    emissive: '#1e293b',
    emissiveIntensity: 0,
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2.5,
    polygonOffsetUnits: -2.5,
  });
  const urbanMat = new THREE.MeshStandardMaterial({
    color: urbanTex ? '#ffffff' : '#475569',
    map: urbanTex,
    roughness: 0.88,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1.8,
    polygonOffsetUnits: -1.8,
  });
  const passMat = new THREE.MeshStandardMaterial({
    color: alleyTex ? '#ffffff' : '#4b5563',
    map: alleyTex,
    roughness: 0.9,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    emissive: '#78350f',
    emissiveIntensity: 0.35,
    roughness: 0.5,
    metalness: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2.2,
    polygonOffsetUnits: -2.2,
  });
  const roundaboutMat = new THREE.MeshStandardMaterial({
    color: roundaboutTex ? '#ffffff' : '#334155',
    map: roundaboutTex,
    emissive: '#1e293b',
    emissiveIntensity: 0,
    roughness: 0.84,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -3.2,
    polygonOffsetUnits: -3.2,
  });
  disposables.push(highwayMat, urbanMat, passMat, railMat, roundaboutMat);

  for (const road of DALAT_ROADS) {
    const drapeClearance =
      road.kind === 'highway'
        ? 0.24
        : road.kind === 'railway'
          ? 0.26
          : road.kind === 'alley'
            ? 0.18
            : 0.2;
    const rawPts = road.points.map(([lat, lng]) => {
      const w = latLngToWorld(lat, lng);
      return new THREE.Vector3(w.x, sampleDrapeWorldY(w.x, w.z, drapeClearance), w.z);
    });
    const curve = new THREE.CatmullRomCurve3(rawPts, false, 'centripetal', 0.5);
    const sampleCount = Math.max(72, Math.round(curve.getLength() * 1.4));
    const densePts = curve.getPoints(sampleCount).map((p) => {
      return new THREE.Vector3(p.x, sampleDrapeWorldY(p.x, p.z, drapeClearance), p.z);
    });
    const drapedCurve = new THREE.CatmullRomCurve3(densePts, false, 'centripetal', 0.5);
    const radius =
      road.kind === 'highway'
        ? 0.56
        : road.kind === 'railway'
          ? 0.28
          : road.kind === 'alley'
            ? 0.26
            : 0.38;
    const mat =
      road.kind === 'highway'
        ? highwayMat
        : road.kind === 'railway'
          ? railMat
          : road.kind === 'alley'
            ? passMat
            : urbanMat;
    const ribbonSegments = Math.max(96, Math.round(drapedCurve.getLength() * 1.6));
    const ribbonGeom = buildTerrainRibbon(drapedCurve, ribbonSegments, radius * 2.15, drapeClearance);
    const ribbonMesh = new THREE.Mesh(ribbonGeom, mat);
    ribbonMesh.name = `Road_${road.id}`;
    ribbonMesh.receiveShadow = true;
    group.add(ribbonMesh);
    disposables.push(ribbonGeom);
  }

  // Iconic Đà Lạt roundabouts draped cleanly slightly above road junctions
  for (const rb of DALAT_ROUNDABOUTS) {
    const rbGeom = buildRoundaboutGeometry(rb, 0.30);
    const rbMesh = new THREE.Mesh(rbGeom, roundaboutMat);
    rbMesh.name = `Junction_${rb.id}`;
    rbMesh.receiveShadow = true;
    group.add(rbMesh);
    disposables.push(rbGeom);
  }

  const update = (elapsed: number) => {
    uniforms.uTime.value = elapsed;
  };

  const setTimeOfDay = (mode: TimeOfDay) => {
    const p = WATER_PALETTES[mode];
    uniforms.uShallowColor.value.set(p.shallow);
    uniforms.uDeepColor.value.set(p.deep);
    uniforms.uGlintColor.value.set(p.glint);
    uniforms.uSkyColor.value.set(p.sky);
    uniforms.uSunDir.value.set(...p.sunDir).normalize();
    highwayMat.emissiveIntensity = mode === 'night' ? 0.16 : 0;
    roundaboutMat.emissiveIntensity = mode === 'night' ? 0.18 : 0;
    railMat.emissiveIntensity = mode === 'night' ? 0.85 : 0.32;
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { group, update, setTimeOfDay, dispose };
}

function buildTerrainRibbon(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  width: number,
  drapeClearance: number
): THREE.BufferGeometry {
  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const vRepeat = Math.max(4, Math.round(curve.getLength() / 5.5));
  const crossFracs = [-1, -0.5, 0, 0.5, 1];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t);
    side.crossVectors(tangent, up).normalize();
    if (side.lengthSq() < 0.001) side.set(1, 0, 0);

    const lx = pt.x - side.x * halfW;
    const lz = pt.z - side.z * halfW;
    const rx = pt.x + side.x * halfW;
    const rz = pt.z + side.z * halfW;

    let y = pt.y;
    for (let k = 0; k < crossFracs.length; k++) {
      const offset = crossFracs[k] * halfW;
      const sx = pt.x + side.x * offset;
      const sz = pt.z + side.z * offset;
      const sy = sampleDrapeWorldY(sx, sz, drapeClearance);
      if (sy > y) y = sy;
    }

    positions.push(lx, y, lz, rx, y, rz);
    uvs.push(0, t * vRepeat, 1, t * vRepeat);

    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}
