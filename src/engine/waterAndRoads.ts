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

const WATER_PALETTES: Record<TimeOfDay, { shallow: string; deep: string; glint: string }> = {
  dawn: { shallow: '#4ca6b8', deep: '#1e5070', glint: '#ffd5b8' },
  day: { shallow: '#38d3ec', deep: '#0e6191', glint: '#ffffff' },
  sunset: { shallow: '#5d7fa1', deep: '#1d3257', glint: '#ffaa75' },
  night: { shallow: '#1c4466', deep: '#091a30', glint: '#7ec8ff' },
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

export function buildWaterAndRoads(): WaterAndRoadsResult {
  const group = new THREE.Group();
  group.name = 'WaterAndRoads';

  const disposables: Array<{ dispose: () => void }> = [];
  const uniforms = {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color(WATER_PALETTES.day.shallow) },
    uDeepColor: { value: new THREE.Color(WATER_PALETTES.day.deep) },
    uGlintColor: { value: new THREE.Color(WATER_PALETTES.day.glint) },
  };

  const waterMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uGlintColor;
      varying vec3 vWorldPos;

      void main() {
        float w1 = sin(vWorldPos.x * 0.95 + uTime * 1.15) * cos(vWorldPos.z * 0.85 - uTime * 0.72);
        float w2 = sin(vWorldPos.x * 2.1 - vWorldPos.z * 1.8 + uTime * 1.7);
        float ripple = 0.5 + 0.35 * w1 + 0.15 * w2;
        vec3 col = mix(uDeepColor, uShallowColor, clamp(ripple * 0.75 + 0.15, 0.0, 1.0));
        float sparkle = pow(max(0.0, w1 * 0.6 + w2 * 0.4), 5.0) * 0.42;
        col = mix(col, uGlintColor, sparkle);
        gl_FragColor = vec4(col, 0.9);
      }
    `,
  });
  disposables.push(waterMat);

  // Build water meshes for all 4 real Đà Lạt lakes
  for (const lake of DALAT_LAKES) {
    const shape = new THREE.Shape();
    const worldPts = lake.points.map(([lat, lng]) => latLngToWorld(lat, lng));
    // Create smooth closed spline contour for poetic lake edges
    const curvePts = worldPts.map((p) => new THREE.Vector2(p.x, -p.z));
    const spline = new THREE.SplineCurve([...curvePts, curvePts[0]]);
    const sampled = spline.getPoints(48);
    sampled.forEach((p, idx) => {
      if (idx === 0) shape.moveTo(p.x, p.y);
      else shape.lineTo(p.x, p.y);
    });
    shape.closePath();

    const waterGeom = new THREE.ShapeGeometry(shape, 16);
    waterGeom.rotateX(-Math.PI / 2);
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
  if (highwayTex) disposables.push(highwayTex);
  if (urbanTex) disposables.push(urbanTex);
  if (alleyTex) disposables.push(alleyTex);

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
  disposables.push(highwayMat, urbanMat, passMat, railMat);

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
    const densePts = curve.getPoints(48).map((p) => {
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
    const ribbonGeom = buildTerrainRibbon(drapedCurve, 72, radius * 2.15, drapeClearance);
    const ribbonMesh = new THREE.Mesh(ribbonGeom, mat);
    ribbonMesh.name = `Road_${road.id}`;
    ribbonMesh.receiveShadow = true;
    group.add(ribbonMesh);
    disposables.push(ribbonGeom);
  }

  const update = (elapsed: number) => {
    uniforms.uTime.value = elapsed;
  };

  const setTimeOfDay = (mode: TimeOfDay) => {
    const p = WATER_PALETTES[mode];
    uniforms.uShallowColor.value.set(p.shallow);
    uniforms.uDeepColor.value.set(p.deep);
    uniforms.uGlintColor.value.set(p.glint);
    highwayMat.emissiveIntensity = mode === 'night' ? 0.16 : 0;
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

    const ly = sampleDrapeWorldY(lx, lz, drapeClearance);
    const ry = sampleDrapeWorldY(rx, rz, drapeClearance);
    const cy = sampleDrapeWorldY(pt.x, pt.z, drapeClearance);
    const y = Math.max(ly, ry, cy, pt.y);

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
