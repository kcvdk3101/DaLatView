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

export function buildMarkersAndRoute(): MarkersAndRouteResult {
  const markersGroup = new THREE.Group();
  markersGroup.name = 'LandmarkMarkers';

  const routeGroup = new THREE.Group();
  routeGroup.name = 'ActiveRoadmapRoute';

  const sharedDisposables: Array<{ dispose: () => void }> = [];

  const stemGeo = new THREE.CylinderGeometry(0.11, 0.11, 3.8, 8);
  stemGeo.translate(0, 1.9, 0);
  const headGeo = new THREE.OctahedronGeometry(0.95, 0);
  const haloGeo = new THREE.RingGeometry(1.15, 1.65, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const hitGeo = new THREE.CylinderGeometry(2.6, 2.6, 7.2, 8);
  hitGeo.translate(0, 3.2, 0);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  sharedDisposables.push(stemGeo, headGeo, haloGeo, hitGeo, hitMat);

  const pinRecords: PinRecord[] = [];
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
    sharedDisposables.push(stemMat, headMat, haloMat);

    const stemMesh = new THREE.Mesh(stemGeo, stemMat);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.position.y = lm.isHotelOrigin ? 5.6 : 4.2;
    const haloRing = new THREE.Mesh(haloGeo, haloMat);
    haloRing.position.y = 0.28;
    if (lm.isHotelOrigin) {
      stemMesh.scale.set(1.4, 1.38, 1.4);
      headMesh.scale.setScalar(1.45);
      haloRing.scale.setScalar(1.6);
    }

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.userData = { landmarkId: lm.id };

    root.add(stemMesh, headMesh, haloRing, hitMesh);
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

  // Dynamic active roadmap route meshes
  let routeTubeMesh: THREE.Mesh | null = null;
  let routeGlowMesh: THREE.Mesh | null = null;
  let routeCurve: THREE.CatmullRomCurve3 | null = null;
  let pulseBeads: THREE.Mesh[] = [];
  const beadGeo = new THREE.SphereGeometry(0.45, 10, 10);
  const beadMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  sharedDisposables.push(beadGeo, beadMat);

  let activeStopIds = new Set<string>();
  let activeSelectedId: string | null = null;

  const clearDynamicRoute = () => {
    if (routeTubeMesh) {
      routeGroup.remove(routeTubeMesh);
      routeTubeMesh.geometry.dispose();
      (routeTubeMesh.material as THREE.Material).dispose();
      routeTubeMesh = null;
    }
    if (routeGlowMesh) {
      routeGroup.remove(routeGlowMesh);
      routeGlowMesh.geometry.dispose();
      (routeGlowMesh.material as THREE.Material).dispose();
      routeGlowMesh = null;
    }
    for (const b of pulseBeads) {
      routeGroup.remove(b);
    }
    pulseBeads = [];
    routeCurve = null;
  };

  const updateSelection = (
    stops: Landmark[],
    summary: RoadmapSummary | null,
    selectedLandmarkId: string | null
  ) => {
    activeStopIds = new Set(stops.map((s) => s.id));
    activeSelectedId = selectedLandmarkId;

    // Update pin visual states
    for (const rec of pinRecords) {
      const inRoute = activeStopIds.has(rec.landmark.id);
      const isSelected = rec.landmark.id === selectedLandmarkId;
      const headMat = rec.headMesh.material as THREE.MeshStandardMaterial;
      const haloMat = rec.haloRing.material as THREE.MeshBasicMaterial;
      const catColor = new THREE.Color(CATEGORY_META[rec.landmark.category].color);

      if (rec.landmark.isHotelOrigin) {
        headMat.color.set('#10b981');
        headMat.emissive.set('#059669');
        headMat.emissiveIntensity = 1.1;
        haloMat.color.set('#34d399');
        haloMat.opacity = 0.95;
        rec.stemMesh.scale.set(1.4, 1.38, 1.4);
        rec.headMesh.scale.setScalar(1.52);
      } else if (inRoute) {
        headMat.color.set('#fbbf24');
        headMat.emissive.set('#d97706');
        headMat.emissiveIntensity = isSelected ? 0.95 : 0.65;
        haloMat.color.set('#fbbf24');
        haloMat.opacity = 0.9;
        rec.stemMesh.scale.set(1.25, 1.18, 1.25);
        rec.headMesh.scale.setScalar(isSelected ? 1.48 : 1.28);
      } else {
        headMat.color.copy(catColor);
        headMat.emissive.copy(catColor);
        headMat.emissiveIntensity = isSelected ? 0.78 : 0.3;
        haloMat.color.copy(catColor);
        haloMat.opacity = isSelected ? 0.8 : 0.45;
        rec.stemMesh.scale.set(1, isSelected ? 1.14 : 0.95, 1);
        rec.headMesh.scale.setScalar(isSelected ? 1.28 : 0.92);
      }
    }

    // Rebuild 3D glowing roadmap spline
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

    // Inner bright golden route core (slightly thicker for crisp mobile visibility!)
    const coreGeom = new THREE.TubeGeometry(routeCurve, tubularSegs, 0.56, 8, false);
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#f59e0b',
      emissiveIntensity: 0.92,
      roughness: 0.2,
      metalness: 0.2,
    });
    routeTubeMesh = new THREE.Mesh(coreGeom, coreMat);
    routeGroup.add(routeTubeMesh);

    // Outer translucent atmospheric halo tube
    const glowGeom = new THREE.TubeGeometry(routeCurve, tubularSegs, 1.08, 8, false);
    const glowMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    routeGlowMesh = new THREE.Mesh(glowGeom, glowMat);
    routeGroup.add(routeGlowMesh);

    // Directional pulse beads flowing from Stop 1 -> Stop N
    const beadCount = Math.min(10, Math.max(3, summary.legs.length * 2));
    for (let i = 0; i < beadCount; i++) {
      const bead = new THREE.Mesh(beadGeo, beadMat);
      routeGroup.add(bead);
      pulseBeads.push(bead);
    }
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
    // Gentle floating bobbing & halo pulsing for pins
    for (let i = 0; i < pinRecords.length; i++) {
      const rec = pinRecords[i];
      const inRoute = activeStopIds.has(rec.landmark.id);
      const isSelected = rec.landmark.id === activeSelectedId;
      const bob = Math.sin(elapsed * 2.4 + i * 0.65) * (inRoute || isSelected ? 0.36 : 0.14);
      rec.headMesh.position.y = (inRoute ? 4.8 : 4.2) + bob;
      rec.headMesh.rotation.y = elapsed * (inRoute ? 1.5 : 0.55) + i;

      const pulse = 1 + Math.sin(elapsed * 3.1 + i * 0.7) * (inRoute ? 0.18 : 0.08);
      rec.haloRing.scale.setScalar(inRoute ? pulse * 1.25 : pulse);
    }

    // Animate traveling route beads showing travel direction Stop 1 -> Stop N
    if (routeCurve && pulseBeads.length > 0) {
      const speed = 0.09;
      for (let i = 0; i < pulseBeads.length; i++) {
        const u = (elapsed * speed + i / pulseBeads.length) % 1;
        const p = routeCurve.getPointAt(u);
        pulseBeads[i].position.set(p.x, p.y + 0.18, p.z);
        const s = 0.8 + Math.sin(elapsed * 6 + i) * 0.25;
        pulseBeads[i].scale.setScalar(s);
      }
    }

    if (tourTraveler.visible) {
      travelerRing.rotation.z = elapsed * 2.2;
      travelerRing.scale.setScalar(1 + Math.sin(elapsed * 5) * 0.12);
    }
  };

  const dispose = () => {
    clearDynamicRoute();
    sharedDisposables.forEach((d) => d.dispose());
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
