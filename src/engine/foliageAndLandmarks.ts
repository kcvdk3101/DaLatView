import * as THREE from 'three';
import {
  DALAT_LANDMARKS,
  DALAT_ROADS,
  TERRAIN_HALF_SIZE,
  getLakeDistanceDeg,
  latLngToWorld,
  sampleWorldHeight,
  worldToLatLng,
} from '../data/dalatGeodata';
import { Landmark, TimeOfDay } from '../types';

export interface FoliageAndLandmarksResult {
  group: THREE.Group;
  update: (elapsed: number) => void;
  setTimeOfDay: (mode: TimeOfDay) => void;
  dispose: () => void;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates realistic inner-city Đà Lạt architecture:
 * - ~880 instanced French-style villas, hillside townhouses & pastel roofs (glowing windows at night!)
 * - ~520 tasteful reduced pine trees confined strictly to real hills & Tuyền Lâm shores
 * - ~120 Mai Anh Đào cherry blossom trees around Hồ Xuân Hương & Trần Hưng Đạo
 * - ~42 neat glasshouses along Vạn Thành & Sào Nam edges
 * - Đồi Cù lush park lawn, Cầu Ông Đạo bridge & bespoke landmark miniatures including Greenview Hotel (56 Khe Sanh)
 */
export interface FoliageAndLandmarksOptions {
  castInstancedShadows?: boolean;
}

export function buildFoliageAndLandmarks(
  options?: FoliageAndLandmarksOptions
): FoliageAndLandmarksResult {
  const castInstancedShadows = options?.castInstancedShadows ?? true;
  const group = new THREE.Group();
  group.name = 'FoliageAndCityArchitecture';

  const disposables: Array<{ dispose: () => void }> = [];
  const rand = createSeededRandom(20261228);
  const dummy = new THREE.Object3D();
  const landmarkWorldPositions = DALAT_LANDMARKS.map((l) => latLngToWorld(l.lat, l.lng));

  // Helper: check distance to nearest landmark miniature
  const nearAnyLandmark = (x: number, z: number, radius: number) => {
    for (const lp of landmarkWorldPositions) {
      if (Math.hypot(x - lp.x, z - lp.z) < radius) return true;
    }
    return false;
  };

  // Precompute world-space road segments once so houses & trees keep road corridors clear
  interface RoadSeg {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    minDistSq: number;
  }
  const roadSegs: RoadSeg[] = [];
  for (const road of DALAT_ROADS) {
    const rawPts = road.points.map(([lat, lng]) => {
      const w = latLngToWorld(lat, lng);
      return new THREE.Vector3(w.x, 0, w.z);
    });
    if (rawPts.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(rawPts, false, 'centripetal', 0.5);
    const sampled = curve.getPoints(24);
    const clearance = road.kind === 'highway' ? 3.4 : road.kind === 'urban' ? 2.5 : 1.8;
    const minDistSq = clearance * clearance;
    for (let i = 0; i < sampled.length - 1; i++) {
      roadSegs.push({
        ax: sampled[i].x,
        az: sampled[i].z,
        bx: sampled[i + 1].x,
        bz: sampled[i + 1].z,
        minDistSq,
      });
    }
  }
  const isNearRoad = (x: number, z: number, scale = 1): boolean => {
    const scaleSq = scale * scale;
    for (let i = 0; i < roadSegs.length; i++) {
      const s = roadSegs[i];
      const abx = s.bx - s.ax;
      const abz = s.bz - s.az;
      const lenSq = abx * abx + abz * abz;
      let t = lenSq > 1e-6 ? ((x - s.ax) * abx + (z - s.az) * abz) / lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = x - (s.ax + t * abx);
      const dz = z - (s.az + t * abz);
      if (dx * dx + dz * dz < s.minDistSq * scaleSq) return true;
    }
    return false;
  };

  // Đồi Cù golf park zone (keep open grassy emerald meadow, no dense houses!)
  const doiCuCenter = latLngToWorld(11.9498, 108.4442);
  const isInsideDoiCu = (x: number, z: number) =>
    Math.hypot((x - doiCuCenter.x) / 17.5, (z - doiCuCenter.z) / 10.5) < 1;

  // =========================================================================
  // 1. Đà Lạt Urban Neighborhoods (~880 French Villas, Townhouses & Shophouses)
  // =========================================================================
  const HOUSE_COUNT = 1150;
  const wallGeo = new THREE.BoxGeometry(1.55, 1.45, 2.05);
  wallGeo.translate(0, 0.72, 0);
  const roofGeo = new THREE.ConeGeometry(1.42, 0.92, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.scale(1.0, 1.0, 1.28);
  roofGeo.translate(0, 1.88, 0);

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.76,
    metalness: 0.05,
    emissive: '#fbbf24',
    emissiveIntensity: 0.0,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.86,
    metalness: 0.04,
  });

  const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, HOUSE_COUNT);
  wallInst.name = 'CityHouseWalls';
  const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, HOUSE_COUNT);
  roofInst.name = 'CityHouseRoofs';
  wallInst.castShadow = castInstancedShadows;
  wallInst.receiveShadow = true;
  roofInst.castShadow = castInstancedShadows;

  const districtCenters: Array<{ lat: number; lng: number; spreadLat: number; spreadLng: number; weight: number }> = [
    // Khu Hòa Bình – Phan Đình Phùng – Chợ Đà Lạt (dense downtown)
    { lat: 11.9462, lng: 108.4342, spreadLat: 0.008, spreadLng: 0.008, weight: 0.24 },
    // Ngã Năm Đại Học – Bùi Thị Xuân – Phù Đổng
    { lat: 11.9575, lng: 108.4455, spreadLat: 0.009, spreadLng: 0.011, weight: 0.20 },
    // Trần Phú – Hoàng Diệu – Huỳnh Thúc Kháng
    { lat: 11.9362, lng: 108.4310, spreadLat: 0.007, spreadLng: 0.008, weight: 0.16 },
    // Yersin – Quang Trung – Ga Cổ
    { lat: 11.9472, lng: 108.4622, spreadLat: 0.007, spreadLng: 0.009, weight: 0.12 },
    // Khe Sanh – Hùng Vương – Trần Hưng Đạo (around Greenview Hotel!)
    { lat: 11.9372, lng: 108.4605, spreadLat: 0.0065, spreadLng: 0.009, weight: 0.14 },
    // Ngô Quyền – Domaine de Marie northwest villas
    { lat: 11.9522, lng: 108.4265, spreadLat: 0.0065, spreadLng: 0.0075, weight: 0.08 },
    // Ba Tháng Hai – Cam Ly hillside homes
    { lat: 11.9428, lng: 108.4255, spreadLat: 0.0055, spreadLng: 0.0065, weight: 0.06 },
  ];

  // Calm desaturated architectural tones so roads, motorbike route & landmarks stay dominant
  const wallPalette = ['#e7e1d6', '#e2d8c8', '#dbe1e6', '#e3d5d2', '#e8dec9', '#d2ddd7', '#dad0c7'];
  const roofPalette = ['#8c6a58', '#7d5b50', '#927060', '#525e6d', '#556352', '#725452', '#7b6a58'];
  const cTmp = new THREE.Color();

  let hPlaced = 0;
  for (let i = 0; i < HOUSE_COUNT * 12 && hPlaced < HOUSE_COUNT; i++) {
    // Weighted district pick
    let r = rand();
    let distCfg = districtCenters[0];
    for (const d of districtCenters) {
      if (r <= d.weight) {
        distCfg = d;
        break;
      }
      r -= d.weight;
    }

    const lat = distCfg.lat + (rand() * 2 - 1) * distCfg.spreadLat;
    const lng = distCfg.lng + (rand() * 2 - 1) * distCfg.spreadLng;
    const w = latLngToWorld(lat, lng);
    if (Math.abs(w.x) > TERRAIN_HALF_SIZE - 4 || Math.abs(w.z) > TERRAIN_HALF_SIZE - 4) continue;
    if (getLakeDistanceDeg(lat, lng).signedDist < 0.0022) continue;
    if (isInsideDoiCu(w.x, w.z)) continue;
    if (nearAnyLandmark(w.x, w.z, 3.8)) continue;
    if (isNearRoad(w.x, w.z)) continue;

    const y = sampleWorldHeight(w.x, w.z);
    const sx = 0.65 + rand() * 0.9;
    const sy = 0.65 + rand() * 1.15;
    const sz = 0.65 + rand() * 0.85;
    // Slight street grid alignment (± 0/90° with small organic hillside tilt)
    const baseRot = Math.floor(rand() * 4) * (Math.PI / 2);
    dummy.position.set(w.x, y - 0.14, w.z);
    dummy.rotation.set(0, baseRot + (rand() - 0.5) * 0.35, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();

    wallInst.setMatrixAt(hPlaced, dummy.matrix);
    roofInst.setMatrixAt(hPlaced, dummy.matrix);

    cTmp.set(wallPalette[Math.floor(rand() * wallPalette.length)]);
    wallInst.setColorAt(hPlaced, cTmp);
    cTmp.set(roofPalette[Math.floor(rand() * roofPalette.length)]);
    roofInst.setColorAt(hPlaced, cTmp);
    hPlaced++;
  }
  wallInst.count = hPlaced;
  roofInst.count = hPlaced;
  wallInst.instanceMatrix.needsUpdate = true;
  roofInst.instanceMatrix.needsUpdate = true;
  if (wallInst.instanceColor) wallInst.instanceColor.needsUpdate = true;
  if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
  group.add(wallInst, roofInst);
  disposables.push(wallGeo, roofGeo, wallMat, roofMat, wallInst, roofInst);

  // Subtle golden city streetlights / glowing downtown window dots at night
  const LIGHT_COUNT = 220;
  const lightPositions = new Float32Array(LIGHT_COUNT * 3);
  for (let i = 0; i < LIGHT_COUNT; i++) {
    const d = districtCenters[i % districtCenters.length];
    const lat = d.lat + (rand() * 2 - 1) * d.spreadLat;
    const lng = d.lng + (rand() * 2 - 1) * d.spreadLng;
    const w = latLngToWorld(lat, lng);
    lightPositions[i * 3] = w.x;
    lightPositions[i * 3 + 1] = sampleWorldHeight(w.x, w.z) + 1.45;
    lightPositions[i * 3 + 2] = w.z;
  }
  const cityGlowGeo = new THREE.BufferGeometry();
  cityGlowGeo.setAttribute('position', new THREE.BufferAttribute(lightPositions, 3));
  const cityGlowMat = new THREE.PointsMaterial({
    color: '#ffd580',
    size: 2.3,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const cityGlowPoints = new THREE.Points(cityGlowGeo, cityGlowMat);
  cityGlowPoints.name = 'CityNightLights';
  group.add(cityGlowPoints);
  disposables.push(cityGlowGeo, cityGlowMat);

  // =========================================================================
  // 2. Refined Reduced Pine Forests (~520 pines on hills & Tuyền Lâm shores ONLY!)
  // =========================================================================
  const PINE_COUNT = 520;
  const pineTrunkGeom = new THREE.CylinderGeometry(0.06, 0.11, 0.72, 5);
  pineTrunkGeom.translate(0, 0.36, 0);
  const pineLowerGeom = new THREE.ConeGeometry(0.5, 1.25, 6);
  pineLowerGeom.translate(0, 1.05, 0);
  const pineUpperGeom = new THREE.ConeGeometry(0.36, 1.05, 6);
  pineUpperGeom.translate(0, 1.72, 0);

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.95 });
  const pineDarkMat = new THREE.MeshStandardMaterial({ color: '#21543a', roughness: 0.88 });
  const pineLightMat = new THREE.MeshStandardMaterial({ color: '#2e6f4a', roughness: 0.86 });

  const trunkInst = new THREE.InstancedMesh(pineTrunkGeom, trunkMat, PINE_COUNT);
  const lowerInst = new THREE.InstancedMesh(pineLowerGeom, pineDarkMat, PINE_COUNT);
  const upperInst = new THREE.InstancedMesh(pineUpperGeom, pineLightMat, PINE_COUNT);
  lowerInst.castShadow = castInstancedShadows;

  const pineZones: Array<{ lat: number; lng: number; radiusLat: number; radiusLng: number }> = [
    // South pine hills: Đồi Robin, Thiền Viện Trúc Lâm & Hồ Tuyền Lâm
    { lat: 11.912, lng: 108.435, radiusLat: 0.015, radiusLng: 0.025 },
    // East pine hill: Khe Sanh, Chùa Tàu & Hồ Than Thở
    { lat: 11.930, lng: 108.474, radiusLat: 0.013, radiusLng: 0.011 },
    { lat: 11.958, lng: 108.478, radiusLat: 0.008, radiusLng: 0.009 },
    // Dinh III hillside pines
    { lat: 11.926, lng: 108.424, radiusLat: 0.008, radiusLng: 0.010 },
    // Đồi Cù park perimeter
    { lat: 11.952, lng: 108.445, radiusLat: 0.004, radiusLng: 0.009 },
  ];

  let placed = 0;
  for (let i = 0; i < PINE_COUNT * 10 && placed < PINE_COUNT; i++) {
    const zCfg = pineZones[placed % pineZones.length];
    const lat = zCfg.lat + (rand() * 2 - 1) * zCfg.radiusLat;
    const lng = zCfg.lng + (rand() * 2 - 1) * zCfg.radiusLng;
    const w = latLngToWorld(lat, lng);
    if (Math.abs(w.x) > TERRAIN_HALF_SIZE - 3 || Math.abs(w.z) > TERRAIN_HALF_SIZE - 3) continue;
    if (getLakeDistanceDeg(lat, lng).signedDist < 0.002) continue;
    if (nearAnyLandmark(w.x, w.z, 3.2)) continue;
    if (isNearRoad(w.x, w.z, 0.72)) continue;
    // Never crowd dense downtown core
    if (lat > 11.938 && lat < 11.951 && lng > 108.430 && lng < 108.458 && rand() > 0.1) continue;

    const y = sampleWorldHeight(w.x, w.z);
    const s = 0.62 + rand() * 0.56;
    dummy.position.set(w.x, y - 0.1, w.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.9 + rand() * 0.25), s);
    dummy.updateMatrix();

    trunkInst.setMatrixAt(placed, dummy.matrix);
    lowerInst.setMatrixAt(placed, dummy.matrix);
    upperInst.setMatrixAt(placed, dummy.matrix);
    cTmp.setRGB(0.88 + rand() * 0.2, 0.96 + rand() * 0.18, 0.88 + rand() * 0.16);
    lowerInst.setColorAt(placed, cTmp);
    upperInst.setColorAt(placed, cTmp);
    placed++;
  }
  trunkInst.count = placed;
  lowerInst.count = placed;
  upperInst.count = placed;
  trunkInst.instanceMatrix.needsUpdate = true;
  lowerInst.instanceMatrix.needsUpdate = true;
  upperInst.instanceMatrix.needsUpdate = true;
  if (lowerInst.instanceColor) lowerInst.instanceColor.needsUpdate = true;
  if (upperInst.instanceColor) upperInst.instanceColor.needsUpdate = true;
  group.add(trunkInst, lowerInst, upperInst);
  disposables.push(
    pineTrunkGeom,
    pineLowerGeom,
    pineUpperGeom,
    trunkMat,
    pineDarkMat,
    pineLightMat,
    trunkInst,
    lowerInst,
    upperInst
  );

  // =========================================================================
  // 3. Mai Anh Đào (Cherry Blossom Trees) lining Hồ Xuân Hương & Trần Hưng Đạo
  // =========================================================================
  const BLOSSOM_COUNT = 120;
  const blossomGeom = new THREE.DodecahedronGeometry(0.58, 0);
  blossomGeom.translate(0, 1.15, 0);
  const blossomMat = new THREE.MeshStandardMaterial({
    color: '#f48fb1',
    roughness: 0.78,
    emissive: '#831843',
    emissiveIntensity: 0.08,
  });
  const blossomInst = new THREE.InstancedMesh(blossomGeom, blossomMat, BLOSSOM_COUNT);
  const blossomCenters = [
    latLngToWorld(11.9445, 108.4472), // Hồ Xuân Hương
    latLngToWorld(11.9362, 108.4565), // Trần Hưng Đạo – Khe Sanh
    latLngToWorld(11.9585, 108.4776), // Hồ Than Thở
  ];
  let bPlaced = 0;
  for (let i = 0; i < 900 && bPlaced < BLOSSOM_COUNT; i++) {
    const center = blossomCenters[Math.floor(rand() * blossomCenters.length)];
    const angle = rand() * Math.PI * 2;
    const dist = 7 + rand() * 16;
    const x = center.x + Math.cos(angle) * dist;
    const z = center.z + Math.sin(angle) * dist;
    const { lat, lng } = worldToLatLng(x, z);
    if (getLakeDistanceDeg(lat, lng).signedDist < 0.0014) continue;
    if (nearAnyLandmark(x, z, 2.8)) continue;
    if (isNearRoad(x, z, 0.72)) continue;
    const y = sampleWorldHeight(x, z);
    const s = 0.7 + rand() * 0.48;
    dummy.position.set(x, y - 0.08, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * 0.85, s);
    dummy.updateMatrix();
    blossomInst.setMatrixAt(bPlaced, dummy.matrix);
    bPlaced++;
  }
  blossomInst.count = bPlaced;
  blossomInst.instanceMatrix.needsUpdate = true;
  group.add(blossomInst);
  disposables.push(blossomGeom, blossomMat, blossomInst);

  // =========================================================================
  // 4. Peripheral Flower Greenhouses (Vạn Thành & Sào Nam / Túi Mơ To)
  // =========================================================================
  const GH_COUNT = 42;
  const ghGeom = new THREE.BoxGeometry(2.1, 0.55, 3.1);
  ghGeom.translate(0, 0.25, 0);
  const ghMat = new THREE.MeshStandardMaterial({
    color: '#e2f1f8',
    roughness: 0.25,
    metalness: 0.2,
    emissive: '#fbbf24',
    emissiveIntensity: 0.06,
    transparent: true,
    opacity: 0.88,
  });
  const ghInst = new THREE.InstancedMesh(ghGeom, ghMat, GH_COUNT);
  const ghZones = [
    latLngToWorld(11.9545, 108.4785), // Thái Phiên / Trại Mát greenhouses
    latLngToWorld(11.9465, 108.4812), // Sào Nam / Túi Mơ To
  ];
  let ghPlaced = 0;
  for (let i = 0; i < 300 && ghPlaced < GH_COUNT; i++) {
    const z = ghZones[i % ghZones.length];
    const wx = z.x + (rand() * 2 - 1) * 10;
    const wz = z.z + (rand() * 2 - 1) * 9;
    const { lat, lng } = worldToLatLng(wx, wz);
    if (getLakeDistanceDeg(lat, lng).signedDist < 0.002) continue;
    const y = sampleWorldHeight(wx, wz);
    dummy.position.set(wx, y - 0.1, wz);
    dummy.rotation.set(0, rand() * 0.45 - 0.22, 0);
    dummy.scale.set(0.85 + rand() * 0.4, 0.9, 0.85 + rand() * 0.4);
    dummy.updateMatrix();
    ghInst.setMatrixAt(ghPlaced, dummy.matrix);
    ghPlaced++;
  }
  ghInst.count = ghPlaced;
  ghInst.instanceMatrix.needsUpdate = true;
  group.add(ghInst);
  disposables.push(ghGeom, ghMat, ghInst);

  // =========================================================================
  // 5. Đồi Cù Green Golf Park Lawn + Cầu Ông Đạo Bridge
  // =========================================================================
  const lawnGeo = new THREE.CylinderGeometry(16, 17, 0.25, 24);
  lawnGeo.scale(1.15, 1, 0.65);
  const lawnMat = new THREE.MeshStandardMaterial({ color: '#4d9b58', roughness: 0.95 });
  const lawn = new THREE.Mesh(lawnGeo, lawnMat);
  lawn.position.set(doiCuCenter.x, sampleWorldHeight(doiCuCenter.x, doiCuCenter.z) - 0.18, doiCuCenter.z);
  lawn.receiveShadow = true;
  group.add(lawn);
  disposables.push(lawnGeo, lawnMat);

  const bridgePos = latLngToWorld(11.9410, 108.4368);
  const bridgeGeo = new THREE.BoxGeometry(5.6, 0.35, 1.8);
  const bridgeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.55 });
  const bridge = new THREE.Mesh(bridgeGeo, bridgeMat);
  bridge.position.set(bridgePos.x, sampleWorldHeight(bridgePos.x, bridgePos.z) + 0.35, bridgePos.z);
  bridge.rotation.y = 0.25;
  group.add(bridge);
  disposables.push(bridgeGeo, bridgeMat);

  // Bespoke 3D miniatures for the user's 15 places + Greenview Hotel
  for (const lm of DALAT_LANDMARKS) {
    const mini = buildLandmarkMiniature(lm, disposables);
    if (mini) {
      mini.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      const w = latLngToWorld(lm.lat, lm.lng);
      const y = sampleWorldHeight(w.x, w.z);
      mini.position.set(w.x, y - 0.1, w.z);
      mini.name = `Mini_${lm.id}`;
      group.add(mini);
    }
  }

  const update = (_elapsed: number) => {
    // Keep lightweight — static city buildings keep frame rate rock solid
  };

  const setTimeOfDay = (mode: TimeOfDay) => {
    if (mode === 'night') {
      wallMat.emissiveIntensity = 0.55;
      wallMat.emissive.set('#f59e0b');
      ghMat.emissiveIntensity = 1.6;
      cityGlowMat.opacity = 0.85;
      blossomMat.emissiveIntensity = 0.28;
    } else if (mode === 'sunset') {
      wallMat.emissiveIntensity = 0.22;
      wallMat.emissive.set('#fb923c');
      ghMat.emissiveIntensity = 0.8;
      cityGlowMat.opacity = 0.45;
      blossomMat.emissiveIntensity = 0.16;
    } else if (mode === 'dawn') {
      wallMat.emissiveIntensity = 0.08;
      ghMat.emissiveIntensity = 0.25;
      cityGlowMat.opacity = 0.18;
      blossomMat.emissiveIntensity = 0.12;
    } else {
      wallMat.emissiveIntensity = 0.0;
      ghMat.emissiveIntensity = 0.04;
      cityGlowMat.opacity = 0.0;
      blossomMat.emissiveIntensity = 0.06;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { group, update, setTimeOfDay, dispose };
}

function buildLandmarkMiniature(
  lm: Landmark,
  disposables: Array<{ dispose: () => void }>
): THREE.Group | null {
  const g = new THREE.Group();
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    disposables.push(geo);
    return geo;
  };

  switch (lm.modelType) {
    case 'hotel': {
      // Greenview Hotel (56 Khe Sanh) — iconic crisp white + emerald boutique hillside hotel!
      const pad = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(3.2, 3.5, 0.25, 24)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#10b981', emissive: '#047857', emissiveIntensity: 0.45 }))
      );
      pad.position.y = 0.12;
      const body = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.2, 3.6, 2.2)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 }))
      );
      body.position.y = 1.9;
      const stripe = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.35, 0.45, 2.35)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#10b981', emissive: '#059669', emissiveIntensity: 0.4 }))
      );
      stripe.position.y = 3.55;
      const roof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.6, 0.4, 1.8)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.45 }))
      );
      roof.position.y = 3.95;
      g.add(pad, body, stripe, roof);
      return g;
    }
    case 'tv_tower': {
      // 98.5m red-and-white lattice TV spire on Đồi Robin / Đống Đa
      const base = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.45, 1.35, 3.6, 4)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.45, metalness: 0.35 }))
      );
      base.position.y = 1.8;
      base.rotation.y = Math.PI / 4;
      const mid = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.24, 0.5, 3.0, 4)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.38 }))
      );
      mid.position.y = 4.9;
      mid.rotation.y = Math.PI / 4;
      const spire = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.06, 0.2, 2.2, 6)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.4 }))
      );
      spire.position.y = 7.4;
      const beacon = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.32, 10, 10)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#fca5a5', emissive: '#ef4444', emissiveIntensity: 1.8 }))
      );
      beacon.position.y = 8.65;
      g.add(base, mid, spire, beacon);
      return g;
    }
    case 'flower_wall': {
      // Hẻm 63 Đống Đa vibrant blossom wall
      const wall = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(3.4, 1.9, 0.55)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.85 }))
      );
      wall.position.y = 0.95;
      g.add(wall);
      const colors = ['#f43f5e', '#fb923c', '#facc15', '#ec4899', '#a855f7'];
      colors.forEach((c, i) => {
        const bush = new THREE.Mesh(
          trackGeo(new THREE.DodecahedronGeometry(0.55, 0)),
          trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }))
        );
        bush.position.set(-1.3 + i * 0.65, 1.35 + (i % 2) * 0.4, 0.36);
        g.add(bush);
      });
      return g;
    }
    case 'boutique': {
      // A Little Đà Lạt (38 Nguyễn Văn Trỗi) charming pastel cottage
      const body = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.5, 1.5, 1.8)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.68 }))
      );
      body.position.y = 0.75;
      const roof = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(1.9, 1.1, 4)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#fb7185', roughness: 0.65 }))
      );
      roof.position.y = 2.0;
      roof.rotation.y = Math.PI / 4;
      g.add(body, roof);
      return g;
    }
    case 'palace': {
      const wallMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.68 }));
      const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.72 }));
      const main = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.35, 1.8)), wallMat);
      main.position.y = 0.68;
      const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.45, 0.28, 2.05)), roofMat);
      roof.position.y = 1.42;
      g.add(main, roof);
      return g;
    }
    case 'cafe_terrace': {
      const deck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.6, 0.45, 2.1)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 }))
      );
      deck.position.y = 0.22;
      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.1, 0.9, 1.5)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#d97706', emissiveIntensity: 0.25 }))
      );
      canopy.position.y = 0.85;
      g.add(deck, canopy);
      return g;
    }
    case 'food_street': {
      const stall = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.2, 0.95, 1.6)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#fb7185', emissive: '#be123c', emissiveIntensity: 0.25 }))
      );
      stall.position.y = 0.48;
      g.add(stall);
      return g;
    }
    default:
      return null;
  }
}
