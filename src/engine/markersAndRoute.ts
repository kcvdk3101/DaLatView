import * as THREE from 'three';
import {
  CATEGORY_META,
  DALAT_LANDMARKS,
  latLngToWorld,
  sampleDrapeWorldY,
  sampleWorldHeight,
  worldToLatLng,
} from '../data/dalatGeodata';
import { ensurePointOutsideLakes } from '../roadmap/dalatStreetGraph';
import { Landmark, RoadmapSummary } from '../types';

export interface PinRecord {
  landmark: Landmark;
  root: THREE.Group;
  hitMesh: THREE.Mesh;
  headMesh: THREE.Mesh;
  haloRing: THREE.Mesh;
  stemMesh: THREE.Mesh;
  anchorWorldLocal: THREE.Vector3; // position of label tip inside boardGroup
  baseY: number;
}

export interface MarkersAndRouteResult {
  markersGroup: THREE.Group;
  routeGroup: THREE.Group;
  pinRecords: PinRecord[];
  hitMeshes: THREE.Mesh[];
  updateSelection: (
    stops: Landmark[],
    summary: RoadmapSummary | null,
    selectedLandmarkId: string | null
  ) => void;
  setHoverChartPoint: (pt: { x: number; y: number; z: number } | null) => void;
  setTourTravelerAt: (progress: number) => {
    position: THREE.Vector3;
    tangent: THREE.Vector3;
  } | null;
  setTourVisible: (visible: boolean) => void;
  getRouteCurve: () => THREE.CatmullRomCurve3 | null;
  update: (elapsed: number) => void;
  dispose: () => void;
}

const CASING_PROFILE: ReadonlyArray<[number, number]> = [
  [-0.8, -0.18],
  [-0.8, 0.02],
  [-0.68, 0.05],
  [0.68, 0.05],
  [0.8, 0.02],
  [0.8, -0.18],
];

const CORE_PROFILE: ReadonlyArray<[number, number]> = [
  [-0.58, 0.05],
  [-0.54, 0.24],
  [-0.24, 0.34],
  [0.24, 0.34],
  [0.54, 0.24],
  [0.58, 0.05],
];

function buildRouteRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  profile: ReadonlyArray<[number, number]>
): THREE.BufferGeometry {
  const ringCount = profile.length;
  const stationCount = segments + 1;
  const sideVertCount = stationCount * ringCount;
  // Extra 2 center vertices for start/end caps
  const positions = new Float32Array((sideVertCount + 2) * 3);
  const indices: number[] = [];

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, pos);
    curve.getTangentAt(u, tan);

    right.crossVectors(tan, worldUp);
    if (right.lengthSq() < 1e-6) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    up.crossVectors(right, tan).normalize();

    const baseIdx = i * ringCount;
    for (let j = 0; j < ringCount; j++) {
      const [rx, uy] = profile[j];
      const vOffset = (baseIdx + j) * 3;
      positions[vOffset] = pos.x + right.x * rx + up.x * uy;
      positions[vOffset + 1] = pos.y + right.y * rx + up.y * uy;
      positions[vOffset + 2] = pos.z + right.z * rx + up.z * uy;
    }

    if (i === 0) {
      const cOffset = sideVertCount * 3;
      positions[cOffset] = pos.x;
      positions[cOffset + 1] = pos.y;
      positions[cOffset + 2] = pos.z;
    } else if (i === segments) {
      const cOffset = (sideVertCount + 1) * 3;
      positions[cOffset] = pos.x;
      positions[cOffset + 1] = pos.y;
      positions[cOffset + 2] = pos.z;
    }
  }

  for (let i = 0; i < segments; i++) {
    const rowA = i * ringCount;
    const rowB = (i + 1) * ringCount;
    for (let j = 0; j < ringCount; j++) {
      const jNext = (j + 1) % ringCount;
      const a = rowA + j;
      const b = rowA + jNext;
      const aNext = rowB + j;
      const bNext = rowB + jNext;
      indices.push(a, b, aNext, b, bNext, aNext);
    }
  }

  // Start cap (normal -tan) and end cap (normal +tan)
  const startCenter = sideVertCount;
  const endCenter = sideVertCount + 1;
  const lastRow = segments * ringCount;
  for (let j = 0; j < ringCount; j++) {
    const jNext = (j + 1) % ringCount;
    indices.push(startCenter, jNext, j);
    indices.push(endCenter, lastRow + j, lastRow + jNext);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface PinExtra {
  haloBacking: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  stemMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  spriteMat: THREE.SpriteMaterial;
}

export function buildMarkersAndRoute(): MarkersAndRouteResult {
  const markersGroup = new THREE.Group();
  markersGroup.name = 'LandmarkMarkers';

  const routeGroup = new THREE.Group();
  routeGroup.name = 'ActiveRoadmapRoute';

  const sharedDisposables: Array<{ dispose: () => void }> = [];
  const badgeTextureCache = new Map<string, THREE.CanvasTexture>();

  const getStopBadgeTexture = (label: string, isHotel: boolean): THREE.CanvasTexture | null => {
    const key = isHotel ? 'hotel:H' : `stop:${label}`;
    const existing = badgeTextureCache.get(key);
    if (existing) return existing;
    if (typeof document === 'undefined') return null;

    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fillStyle = isHotel ? '#064e3b' : '#0f172a';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = isHotel ? '#34d399' : '#fbbf24';
    ctx.stroke();

    ctx.font = '800 58px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isHotel ? '#ecfdf5' : '#fef9c3';
    ctx.fillText(label, 64, 68);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    badgeTextureCache.set(key, tex);
    return tex;
  };

  // Pre-allocated scratch objects (zero allocations in update() and updateSelection())
  const _pos = new THREE.Vector3();
  const _tan = new THREE.Vector3();
  const _left = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _scaleVec = new THREE.Vector3();
  const _rotMat = new THREE.Matrix4();
  const _instMat = new THREE.Matrix4();
  const _tmpColor = new THREE.Color();
  const _mutedColor = new THREE.Color('#475569');

  const stemGeo = new THREE.CylinderGeometry(0.11, 0.11, 3.8, 8);
  stemGeo.translate(0, 1.9, 0);
  const headGeo = new THREE.OctahedronGeometry(0.95, 0);
  const haloGeo = new THREE.RingGeometry(1.15, 1.65, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const haloBackingGeo = new THREE.RingGeometry(0.95, 1.92, 24);
  haloBackingGeo.rotateX(-Math.PI / 2);
  const haloBackingMat = new THREE.MeshBasicMaterial({
    color: '#0f172a',
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  const hitGeo = new THREE.CylinderGeometry(2.6, 2.6, 7.2, 8);
  hitGeo.translate(0, 3.2, 0);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  sharedDisposables.push(stemGeo, headGeo, haloGeo, haloBackingGeo, haloBackingMat, hitGeo, hitMat);

  const pinRecords: PinRecord[] = [];
  const pinExtras: PinExtra[] = [];
  const hitMeshes: THREE.Mesh[] = [];

  for (const lm of DALAT_LANDMARKS) {
    const w = latLngToWorld(lm.lat, lm.lng);
    const groundY = sampleWorldHeight(w.x, w.z);
    const root = new THREE.Group();
    root.position.set(w.x, groundY, w.z);
    root.name = `Pin_${lm.id}`;

    const catColor = new THREE.Color(CATEGORY_META[lm.category].color);
    const stemMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.4,
      metalness: 0.4,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: catColor,
      emissive: catColor,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.3,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: catColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const spriteMat = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    sharedDisposables.push(stemMat, headMat, haloMat, spriteMat);

    const stemMesh = new THREE.Mesh(stemGeo, stemMat);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.position.y = lm.isHotelOrigin ? 5.6 : 4.2;
    const haloRing = new THREE.Mesh(haloGeo, haloMat);
    haloRing.position.y = 0.28;
    const haloBacking = new THREE.Mesh(haloBackingGeo, haloBackingMat);
    haloBacking.position.y = 0.24;
    haloBacking.visible = Boolean(lm.isHotelOrigin);

    const badgeSprite = new THREE.Sprite(spriteMat);
    badgeSprite.position.set(0, lm.isHotelOrigin ? 7.6 : 6.4, 0);
    badgeSprite.scale.setScalar(lm.isHotelOrigin ? 2.7 : 2.4);
    badgeSprite.renderOrder = 5;
    badgeSprite.visible = false;

    if (lm.isHotelOrigin) {
      stemMesh.scale.set(1.45, 1.42, 1.45);
      headMesh.scale.setScalar(1.55);
      haloRing.scale.setScalar(1.6);
      haloBacking.scale.setScalar(1.6);
    }

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.userData = { landmarkId: lm.id };

    root.add(stemMesh, headMesh, haloBacking, haloRing, badgeSprite, hitMesh);
    markersGroup.add(root);
    hitMeshes.push(hitMesh);

    pinRecords.push({
      landmark: lm,
      root,
      hitMesh,
      headMesh,
      haloRing,
      stemMesh,
      anchorWorldLocal: new THREE.Vector3(w.x, groundY + (lm.isHotelOrigin ? 7.2 : 5.6), w.z),
      baseY: groundY,
    });
    pinExtras.push({
      haloBacking,
      badgeSprite,
      stemMat,
      headMat,
      haloMat,
      spriteMat,
    });
  }

  // Hover sync beacon (linked to SVG elevation chart)
  const hoverBeaconGeo = new THREE.SphereGeometry(0.95, 16, 16);
  const hoverBeaconMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.9,
  });
  const hoverBeacon = new THREE.Mesh(hoverBeaconGeo, hoverBeaconMat);
  hoverBeacon.visible = false;
  markersGroup.add(hoverBeacon);
  sharedDisposables.push(hoverBeaconGeo, hoverBeaconMat);

  // 3D Tour Traveler capsule moving along active roadmap curve
  const tourTraveler = new THREE.Group();
  const travelerBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 16, 16),
    new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#f59e0b',
      emissiveIntensity: 1.4,
      roughness: 0.2,
    })
  );
  const travelerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, 0.14, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' })
  );
  travelerRing.rotation.x = Math.PI / 2;
  tourTraveler.add(travelerBody, travelerRing);
  tourTraveler.visible = false;
  markersGroup.add(tourTraveler);
  sharedDisposables.push(
    travelerBody.geometry,
    travelerBody.material,
    travelerRing.geometry,
    travelerRing.material
  );

  // Shared 3D directional chevron geometry & material (single InstancedMesh draw call)
  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(0, 0.72);
  chevronShape.lineTo(-0.62, -0.45);
  chevronShape.lineTo(0, -0.1);
  chevronShape.lineTo(0.62, -0.45);
  chevronShape.closePath();

  const chevronGeo = new THREE.ExtrudeGeometry(chevronShape, {
    depth: 0.18,
    bevelEnabled: false,
  });
  chevronGeo.translate(0, 0, -0.09);
  chevronGeo.rotateX(Math.PI / 2);

  const chevronMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef3c7',
    emissiveIntensity: 0.65,
    roughness: 0.3,
    metalness: 0.05,
  });
  sharedDisposables.push(chevronGeo, chevronMat);

  // Dynamic active roadmap route meshes
  let routeTubeMesh: THREE.Mesh | null = null;
  let routeCasingMesh: THREE.Mesh | null = null;
  let chevronInstancedMesh: THREE.InstancedMesh | null = null;
  let chevronCount = 0;
  let routeCurve: THREE.CatmullRomCurve3 | null = null;

  let activeStopIds = new Set<string>();
  let activeSelectedId: string | null = null;

  const clearDynamicRoute = () => {
    if (routeTubeMesh) {
      routeGroup.remove(routeTubeMesh);
      routeTubeMesh.geometry.dispose();
      (routeTubeMesh.material as THREE.Material).dispose();
      routeTubeMesh = null;
    }
    if (routeCasingMesh) {
      routeGroup.remove(routeCasingMesh);
      routeCasingMesh.geometry.dispose();
      (routeCasingMesh.material as THREE.Material).dispose();
      routeCasingMesh = null;
    }
    if (chevronInstancedMesh) {
      routeGroup.remove(chevronInstancedMesh);
      chevronInstancedMesh.dispose();
      chevronInstancedMesh = null;
      chevronCount = 0;
    }
    routeCurve = null;
  };

  const updateSelection = (
    stops: Landmark[],
    summary: RoadmapSummary | null,
    selectedLandmarkId: string | null
  ) => {
    activeStopIds = new Set(stops.map((s) => s.id));
    activeSelectedId = selectedLandmarkId;

    const stopOrderMap = new Map<string, number>();
    let visitNum = 0;
    for (const s of stops) {
      if (s.isHotelOrigin) {
        stopOrderMap.set(s.id, 0);
      } else {
        visitNum++;
        stopOrderMap.set(s.id, visitNum);
      }
    }

    // Update pin visual states
    for (let i = 0; i < pinRecords.length; i++) {
      const rec = pinRecords[i];
      const extra = pinExtras[i];
      const inRoute = activeStopIds.has(rec.landmark.id);
      const isSelected = rec.landmark.id === selectedLandmarkId;
      const headMat = extra.headMat;
      const stemMat = extra.stemMat;
      const haloMat = extra.haloMat;

      if (rec.landmark.isHotelOrigin) {
        headMat.color.set('#10b981');
        headMat.emissive.set('#059669');
        headMat.emissiveIntensity = 0.95;
        stemMat.color.set('#f8fafc');
        haloMat.color.set('#34d399');
        haloMat.opacity = 0.98;
        extra.haloBacking.visible = true;
        rec.stemMesh.scale.set(1.45, 1.42, 1.45);
        rec.headMesh.scale.setScalar(1.55);

        const tex = getStopBadgeTexture('H', true);
        extra.spriteMat.map = tex;
        extra.spriteMat.needsUpdate = true;
        extra.badgeSprite.visible = tex !== null;
      } else if (inRoute) {
        const order = stopOrderMap.get(rec.landmark.id);
        headMat.color.set('#fbbf24');
        headMat.emissive.set('#d97706');
        headMat.emissiveIntensity = isSelected ? 1.05 : 0.78;
        stemMat.color.set('#f8fafc');
        haloMat.color.set('#fde047');
        haloMat.opacity = 0.96;
        extra.haloBacking.visible = true;
        rec.stemMesh.scale.set(1.3, 1.24, 1.3);
        rec.headMesh.scale.setScalar(isSelected ? 1.52 : 1.34);

        const tex = order !== undefined ? getStopBadgeTexture(String(order), false) : null;
        extra.spriteMat.map = tex;
        extra.spriteMat.needsUpdate = true;
        extra.badgeSprite.visible = tex !== null;
      } else if (isSelected) {
        _tmpColor.set(CATEGORY_META[rec.landmark.category].color);
        headMat.color.copy(_tmpColor);
        headMat.emissive.copy(_tmpColor);
        headMat.emissiveIntensity = 0.65;
        stemMat.color.set('#cbd5e1');
        haloMat.color.copy(_tmpColor);
        haloMat.opacity = 0.78;
        extra.haloBacking.visible = true;
        rec.stemMesh.scale.set(1.0, 1.08, 1.0);
        rec.headMesh.scale.setScalar(1.2);
        extra.badgeSprite.visible = false;
      } else {
        _tmpColor.set(CATEGORY_META[rec.landmark.category].color).lerp(_mutedColor, 0.55);
        headMat.color.copy(_tmpColor);
        headMat.emissive.copy(_tmpColor);
        headMat.emissiveIntensity = 0.08;
        stemMat.color.set('#64748b');
        haloMat.color.copy(_tmpColor);
        haloMat.opacity = 0.18;
        extra.haloBacking.visible = false;
        rec.stemMesh.scale.set(0.68, 0.65, 0.68);
        rec.headMesh.scale.setScalar(0.62);
        extra.badgeSprite.visible = false;
      }
    }

    // Rebuild 3D navigation route casing, core, and directional chevron instances
    clearDynamicRoute();
    if (!summary || summary.legs.length === 0) return;

    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < summary.legs.length; i++) {
      const leg = summary.legs[i];
      for (let j = 0; j < leg.waypointsWorld.length; j++) {
        if (i > 0 && j === 0) continue;
        const p = leg.waypointsWorld[j];
        const { lat, lng } = worldToLatLng(p.x, p.z);
        const [safeLat, safeLng] = ensurePointOutsideLakes(lat, lng, 0.0005);
        const sw = latLngToWorld(safeLat, safeLng);
        pts.push(new THREE.Vector3(sw.x, sampleDrapeWorldY(sw.x, sw.z, 0.88), sw.z));
      }
    }
    if (pts.length < 2) return;

    // Low tension avoids spline overshoot across concave lake shorelines
    routeCurve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.14);
    const tubularSegs = Math.min(420, Math.max(100, pts.length * 2));

    // Dark obsidian casing beneath core (~38% wider) for crisp contrast over any terrain/mode
    const casingGeom = buildRouteRibbonGeometry(routeCurve, tubularSegs, CASING_PROFILE);
    const casingMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.85,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    routeCasingMesh = new THREE.Mesh(casingGeom, casingMat);
    routeCasingMesh.name = 'RouteCasingMesh';
    routeCasingMesh.renderOrder = 1;
    routeGroup.add(routeCasingMesh);

    // High-contrast golden-amber crowned core ribbon (moderate roughness, no white blowout)
    const coreGeom = buildRouteRibbonGeometry(routeCurve, tubularSegs, CORE_PROFILE);
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.55,
      roughness: 0.36,
      metalness: 0.12,
    });
    routeTubeMesh = new THREE.Mesh(coreGeom, coreMat);
    routeTubeMesh.name = 'RouteCoreMesh';
    routeTubeMesh.renderOrder = 2;
    routeGroup.add(routeTubeMesh);

    // Directional 3D chevrons traveling Stop 1 -> Stop N in a single InstancedMesh draw call
    chevronCount = Math.min(28, Math.max(8, Math.round(routeCurve.getLength() / 14)));
    chevronInstancedMesh = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronCount);
    chevronInstancedMesh.name = 'RouteDirectionalChevrons';
    chevronInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    chevronInstancedMesh.frustumCulled = false;
    chevronInstancedMesh.renderOrder = 3;
    routeGroup.add(chevronInstancedMesh);

    // Populate initial chevron transforms immediately so first rendered frame is positioned
    update(0);
  };

  const setHoverChartPoint = (pt: { x: number; y: number; z: number } | null) => {
    if (!pt) {
      hoverBeacon.visible = false;
      return;
    }
    hoverBeacon.visible = true;
    hoverBeacon.position.set(pt.x, pt.y + 1.5, pt.z);
  };

  const setTourTravelerAt = (progress: number) => {
    if (!routeCurve) return null;
    const clamped = Math.max(0, Math.min(1, progress));
    const position = routeCurve.getPointAt(clamped);
    const tangent = routeCurve.getTangentAt(clamped);
    tourTraveler.position.set(position.x, position.y + 1.25, position.z);
    return { position, tangent };
  };

  const setTourVisible = (visible: boolean) => {
    tourTraveler.visible = visible;
  };

  const update = (elapsed: number) => {
    // Gentle floating bobbing & halo pulsing for pins (zero allocations)
    for (let i = 0; i < pinRecords.length; i++) {
      const rec = pinRecords[i];
      const extra = pinExtras[i];
      const isHotel = Boolean(rec.landmark.isHotelOrigin);
      const inRoute = activeStopIds.has(rec.landmark.id);
      const isSelected = rec.landmark.id === activeSelectedId;
      const isActive = isHotel || inRoute || isSelected;

      const bob = Math.sin(elapsed * 2.4 + i * 0.65) * (isActive ? 0.34 : 0.06);
      const baseHeadY = isHotel ? 5.6 : inRoute ? 4.8 : isSelected ? 4.2 : 3.1;
      rec.headMesh.position.y = baseHeadY + bob;
      rec.headMesh.rotation.y = elapsed * (isActive ? 1.45 : 0.45) + i;

      if (extra.badgeSprite.visible) {
        extra.badgeSprite.position.y = rec.headMesh.position.y + (isHotel ? 2.1 : 1.85);
      }

      const pulse = 1 + Math.sin(elapsed * 3.1 + i * 0.7) * (isActive ? 0.16 : 0.05);
      const haloScale = isActive ? pulse * 1.28 : pulse * 0.72;
      rec.haloRing.scale.setScalar(haloScale);
      if (extra.haloBacking.visible) {
        extra.haloBacking.scale.setScalar(haloScale);
      }
    }

    // Animate traveling 3D directional chevrons from Stop 1 -> Stop N (zero allocations)
    if (routeCurve && chevronInstancedMesh && chevronCount > 0) {
      const speed = 0.065;
      for (let i = 0; i < chevronCount; i++) {
        const u = (elapsed * speed + i / chevronCount) % 1;
        routeCurve.getPointAt(u, _pos);
        routeCurve.getTangentAt(u, _tan);

        _left.crossVectors(_worldUp, _tan);
        if (_left.lengthSq() < 1e-6) {
          _left.set(1, 0, 0);
        } else {
          _left.normalize();
        }
        _up.crossVectors(_tan, _left).normalize();

        _rotMat.makeBasis(_left, _up, _tan);
        _pos.addScaledVector(_up, 0.46);

        const s = 0.92 + Math.sin(elapsed * 4.5 + i * 0.9) * 0.12;
        _scaleVec.set(s, s, s);
        _instMat.copy(_rotMat).scale(_scaleVec).setPosition(_pos);
        chevronInstancedMesh.setMatrixAt(i, _instMat);
      }
      chevronInstancedMesh.instanceMatrix.needsUpdate = true;
    }

    if (tourTraveler.visible) {
      travelerRing.rotation.z = elapsed * 2.2;
      travelerRing.scale.setScalar(1 + Math.sin(elapsed * 5) * 0.12);
    }
  };

  const dispose = () => {
    clearDynamicRoute();
    for (const d of sharedDisposables) {
      d.dispose();
    }
    for (const tex of badgeTextureCache.values()) {
      tex.dispose();
    }
    badgeTextureCache.clear();
  };

  return {
    markersGroup,
    routeGroup,
    pinRecords,
    hitMeshes,
    updateSelection,
    setHoverChartPoint,
    setTourTravelerAt,
    setTourVisible,
    getRouteCurve: () => routeCurve,
    update,
    dispose,
  };
}
