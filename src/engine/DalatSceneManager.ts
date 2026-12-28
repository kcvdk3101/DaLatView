import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { latLngToWorld, sampleWorldHeight } from '../data/dalatGeodata';
import {
  CameraTelemetry,
  Landmark,
  ProjectedLegLabel,
  ProjectedPinLabel,
  RoadmapSummary,
  TimeOfDay,
} from '../types';
import { buildFoliageAndLandmarks } from './foliageAndLandmarks';
import { buildMarkersAndRoute } from './markersAndRoute';
import { buildDalatTerrain } from './terrainBuilder';
import { buildWaterAndRoads } from './waterAndRoads';

interface SkyTheme {
  bg: string;
  fog: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fillColor: string;
  fillIntensity: number;
}

const SKY_THEMES: Record<TimeOfDay, SkyTheme> = {
  dawn: {
    bg: '#1c2b43',
    fog: '#5e6b85',
    fogDensity: 0.0022,
    hemiSky: '#ffcba4',
    hemiGround: '#1e322e',
    hemiIntensity: 0.9,
    sunColor: '#ffbf85',
    sunIntensity: 1.5,
    sunPos: [120, 62, 75],
    fillColor: '#7eb6ff',
    fillIntensity: 0.65,
  },
  day: {
    bg: '#1c3b57',
    fog: '#355875',
    fogDensity: 0.0011,
    hemiSky: '#e8f6ff',
    hemiGround: '#355942',
    hemiIntensity: 1.25,
    sunColor: '#fff7e6',
    sunIntensity: 2.18,
    sunPos: [95, 138, 92],
    fillColor: '#8ad0ff',
    fillIntensity: 0.72,
  },
  sunset: {
    bg: '#1b1429',
    fog: '#4a2b3d',
    fogDensity: 0.002,
    hemiSky: '#ff9d76',
    hemiGround: '#261e2e',
    hemiIntensity: 0.85,
    sunColor: '#ff7b47',
    sunIntensity: 1.85,
    sunPos: [-125, 48, 65],
    fillColor: '#909dff',
    fillIntensity: 0.68,
  },
  night: {
    bg: '#070e1b',
    fog: '#0c1a30',
    fogDensity: 0.0021,
    hemiSky: '#3b649c',
    hemiGround: '#0e1726',
    hemiIntensity: 0.58,
    sunColor: '#9bc4ff',
    sunIntensity: 0.85,
    sunPos: [-80, 110, -70],
    fillColor: '#fbbf24',
    fillIntensity: 0.55,
  },
};

export interface SceneCallbacks {
  onPinClick: (landmarkId: string) => void;
  onPinHover?: (landmarkId: string | null) => void;
  onLabelsUpdate: (pins: ProjectedPinLabel[], legs: ProjectedLegLabel[]) => void;
  onTelemetryUpdate: (telemetry: CameraTelemetry) => void;
  onTourProgress?: (progress: number, stopIndex: number | null, finished: boolean) => void;
}

interface CameraAnim {
  startTime: number;
  durationMs: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
}

export class DalatSceneManager {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private boardGroup: THREE.Group;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private mistPoints: THREE.Points;

  private terrain: ReturnType<typeof buildDalatTerrain>;
  private waterAndRoads: ReturnType<typeof buildWaterAndRoads>;
  private foliageAndLandmarks: ReturnType<typeof buildFoliageAndLandmarks>;
  private markersAndRoute: ReturnType<typeof buildMarkersAndRoute>;

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private pointerNDC = new THREE.Vector2();

  private rafId = 0;
  private clock = new THREE.Clock();
  private isDisposed = false;

  // Board Flip 180° state
  private isFlipped180 = false;
  private flipAnim: { start: number; duration: number; fromX: number; toX: number } | null = null;
  private is2D = false;
  private cameraAnim: CameraAnim | null = null;

  // Roadmap state cached for label projection
  private activeStops: Landmark[] = [];
  private activeSummary: RoadmapSummary | null = null;
  private selectedLandmarkId: string | null = null;
  private lastTelemetryTime = 0;

  // Fly-through tour state
  private tourActive = false;
  private tourPaused = false;
  private tourProgress = 0;
  private tourSpeed = 1;
  private tourLastAnnouncedStop = -1;
  private mobileSheetMode: 'peek' | 'half' | 'full' = 'half';

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    const dayTheme = SKY_THEMES.day;
    this.scene.background = new THREE.Color(dayTheme.bg);
    this.scene.fog = new THREE.FogExp2(dayTheme.fog, dayTheme.fogDensity);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(aspect < 0.85 ? 48 : 42, aspect, 0.5, 1600);
    const frame = this.getDefault3DFraming();
    this.camera.position.copy(frame.pos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 680;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minPolarAngle = 0.04;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.target.copy(frame.target);

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight(dayTheme.hemiSky, dayTheme.hemiGround, dayTheme.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(dayTheme.sunColor, dayTheme.sunIntensity);
    this.sunLight.position.set(...dayTheme.sunPos);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = 115;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(dayTheme.fillColor, dayTheme.fillIntensity);
    this.fillLight.position.set(-100, 68, -90);
    this.scene.add(this.fillLight);

    // Soft floating highland mist particles
    this.mistPoints = this.createMistParticles();
    this.scene.add(this.mistPoints);

    // Unified rotatable/flippable 3D maquette board
    this.boardGroup = new THREE.Group();
    this.boardGroup.name = 'DalatMaquetteBoard';
    this.scene.add(this.boardGroup);

    this.terrain = buildDalatTerrain();
    this.waterAndRoads = buildWaterAndRoads();
    this.foliageAndLandmarks = buildFoliageAndLandmarks();
    this.markersAndRoute = buildMarkersAndRoute();

    this.boardGroup.add(
      this.terrain.terrainGroup,
      this.waterAndRoads.group,
      this.foliageAndLandmarks.group,
      this.markersAndRoute.markersGroup,
      this.markersAndRoute.routeGroup
    );

    this.attachEvents();
    this.animate();
  }

  private createMistParticles(): THREE.Points {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * 110;
      positions[i * 3 + 1] = 8 + Math.random() * 19;
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * 110;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e0f2fe',
      size: 4.5,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'HighlandMist';
    return pts;
  }

  private attachEvents(): void {
    window.addEventListener('resize', this.handleResize);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointermove', this.handlePointerMove);
  }

  private getAspectScale(): number {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    if (aspect >= 1.15) return 1.0;
    // Tighter portrait scale so the enlarged 216×216 sa bàn fills ~92–96% of phone width cleanly
    return Math.min(1.42, Math.max(1.0, 0.9 / Math.pow(aspect, 0.52)));
  }

  private getDefault3DFraming(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 1024;
    const scale = this.getAspectScale();
    const targetZ = isNarrow ? (this.mobileSheetMode === 'half' ? 46 : this.mobileSheetMode === 'peek' ? 4 : 62) : 2;
    return {
      pos: new THREE.Vector3(
        0,
        (isNarrow ? 168 : 158) * scale,
        (isNarrow ? 214 : 206) * scale
      ),
      target: new THREE.Vector3(0, 8, targetZ),
    };
  }

  private getFlip180Framing(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 1024;
    const scale = this.getAspectScale();
    const targetZ = isNarrow ? (this.mobileSheetMode === 'half' ? 68 : 8) : 14;
    return {
      pos: new THREE.Vector3(0, 415 * scale, isNarrow ? 64 : 38),
      target: new THREE.Vector3(0, 4, targetZ),
    };
  }

  public zoomBy(factor: number): void {
    this.stopTour();
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = offset.length();
    const nextLen = Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, len * factor));
    offset.setLength(nextLen);
    this.animateCameraTo(this.controls.target.clone().add(offset), this.controls.target.clone(), 280);
  }

  public setMobileSheetMode(sheetMode: 'peek' | 'half' | 'full'): void {
    if (this.mobileSheetMode === sheetMode) return;
    this.mobileSheetMode = sheetMode;
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 1024;
    if (!isNarrow || this.tourActive) return;
    const f = this.isFlipped180 ? this.getFlip180Framing() : this.getDefault3DFraming();
    this.animateCameraTo(f.pos, f.target, 380);
  }

  private handleResize = (): void => {
    if (this.isDisposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    this.camera.fov = aspect < 0.85 ? 48 : 42;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (!this.tourActive) {
      const f = this.isFlipped180 ? this.getFlip180Framing() : this.getDefault3DFraming();
      this.camera.position.copy(f.pos);
      this.controls.target.copy(f.target);
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    // Cancel scripted camera fly-through transitions when user grabs camera manually
    this.cameraAnim = null;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.isFlipped180) {
      this.renderer.domElement.style.cursor = 'grab';
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.markersAndRoute.hitMeshes, false);
    if (hits.length > 0) {
      this.renderer.domElement.style.cursor = 'pointer';
      const id = hits[0].object.userData.landmarkId as string;
      this.callbacks.onPinHover?.(id);
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.callbacks.onPinHover?.(null);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved > 6 || this.isFlipped180) return; // Ignore orbit drags or clicks on underside blueprint

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.markersAndRoute.hitMeshes, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.landmarkId as string;
      this.callbacks.onPinClick(id);
    }
  };

  private animateCameraTo(toPos: THREE.Vector3, toTarget: THREE.Vector3, durationMs = 700): void {
    this.cameraAnim = {
      startTime: performance.now(),
      durationMs,
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
    };
  }

  public updateRoadmap(
    stops: Landmark[],
    summary: RoadmapSummary | null,
    selectedLandmarkId: string | null
  ): void {
    this.activeStops = stops;
    this.activeSummary = summary;
    this.selectedLandmarkId = selectedLandmarkId;
    this.markersAndRoute.updateSelection(stops, summary, selectedLandmarkId);
    this.terrain.updateBlueprintTexture(stops, summary);
  }

  public setHoverChartPoint(pt: { x: number; y: number; z: number } | null): void {
    this.markersAndRoute.setHoverChartPoint(pt);
  }

  public setTimeOfDay(mode: TimeOfDay): void {
    const t = SKY_THEMES[mode];
    this.scene.background = new THREE.Color(t.bg);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(t.fog);
      this.scene.fog.density = t.fogDensity;
    }
    this.hemiLight.color.set(t.hemiSky);
    this.hemiLight.groundColor.set(t.hemiGround);
    this.hemiLight.intensity = t.hemiIntensity;
    this.sunLight.color.set(t.sunColor);
    this.sunLight.intensity = t.sunIntensity;
    this.sunLight.position.set(...t.sunPos);
    this.fillLight.color.set(t.fillColor);
    this.fillLight.intensity = t.fillIntensity;

    const mistMat = this.mistPoints.material as THREE.PointsMaterial;
    mistMat.opacity = mode === 'dawn' ? 0.28 : mode === 'night' ? 0.08 : mode === 'sunset' ? 0.16 : 0.13;
    mistMat.color.set(mode === 'sunset' ? '#ffd2b8' : mode === 'dawn' ? '#ffe8d6' : '#e0f2fe');

    this.waterAndRoads.setTimeOfDay(mode);
    this.foliageAndLandmarks.setTimeOfDay(mode);
  }

  public rotateByAngle(deltaRad: number): void {
    this.stopTour();
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += deltaRad;
    offset.setFromSpherical(spherical);
    this.animateCameraTo(this.controls.target.clone().add(offset), this.controls.target.clone(), 550);
  }

  public snapToCardinal(dir: 'N' | 'E' | 'S' | 'W'): void {
    this.stopTour();
    const targetTheta = dir === 'N' ? 0 : dir === 'E' ? Math.PI / 2 : dir === 'S' ? Math.PI : -Math.PI / 2;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta = targetTheta;
    offset.setFromSpherical(spherical);
    this.animateCameraTo(this.controls.target.clone().add(offset), this.controls.target.clone(), 620);
  }

  public toggleTilt2D3D(): boolean {
    this.stopTour();
    this.is2D = !this.is2D;
    const scale = this.getAspectScale();
    const def = this.getDefault3DFraming();
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);

    if (this.is2D) {
      spherical.phi = 0.06;
      spherical.radius = 305 * scale;
      offset.setFromSpherical(spherical);
      this.animateCameraTo(def.target.clone().add(offset), def.target, 680);
    } else {
      this.animateCameraTo(def.pos, def.target, 680);
    }
    return this.is2D;
  }

  public toggleFlipBoard180(): boolean {
    this.stopTour();
    this.isFlipped180 = !this.isFlipped180;
    this.flipAnim = {
      start: performance.now(),
      duration: 920,
      fromX: this.boardGroup.rotation.x,
      toX: this.isFlipped180 ? Math.PI : 0,
    };
    this.mistPoints.visible = !this.isFlipped180;

    if (this.isFlipped180) {
      const f = this.getFlip180Framing();
      this.animateCameraTo(f.pos, f.target, 920);
    } else {
      this.is2D = false;
      const f = this.getDefault3DFraming();
      this.animateCameraTo(f.pos, f.target, 920);
    }
    return this.isFlipped180;
  }

  public setAutoRotate(enabled: boolean): void {
    this.controls.autoRotate = enabled;
  }

  public resetView(): void {
    this.stopTour();
    if (this.isFlipped180) {
      this.toggleFlipBoard180();
      return;
    }
    this.is2D = false;
    const f = this.getDefault3DFraming();
    this.animateCameraTo(f.pos, f.target, 720);
  }

  public focusLandmark(landmark: Landmark): void {
    if (this.isFlipped180) this.toggleFlipBoard180();
    this.stopTour();
    const w = latLngToWorld(landmark.lat, landmark.lng);
    const y = sampleWorldHeight(w.x, w.z);
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 1024;
    const targetZOffset = isNarrow && this.mobileSheetMode === 'half' ? 16 : 0;
    const target = new THREE.Vector3(w.x, y + 2, w.z + targetZOffset);
    const camPos = new THREE.Vector3(w.x + 28, y + (isNarrow ? 68 : 48), w.z + (isNarrow ? 74 : 52));
    this.animateCameraTo(camPos, target, 760);
  }

  public startTour(): boolean {
    if (!this.markersAndRoute.getRouteCurve() || this.activeStops.length < 2) return false;
    if (this.isFlipped180) {
      this.isFlipped180 = false;
      this.boardGroup.rotation.x = 0;
      this.mistPoints.visible = true;
    }
    this.cameraAnim = null;
    this.tourActive = true;
    this.tourPaused = false;
    this.controls.autoRotate = false;
    if (this.tourProgress >= 0.995) {
      this.tourProgress = 0;
      this.tourLastAnnouncedStop = -1;
    }
    this.markersAndRoute.setTourVisible(true);
    return true;
  }

  public togglePauseTour(): boolean {
    if (!this.tourActive) return false;
    this.tourPaused = !this.tourPaused;
    return this.tourPaused;
  }

  public stopTour(): void {
    this.tourActive = false;
    this.tourPaused = false;
    this.tourProgress = 0;
    this.tourLastAnnouncedStop = -1;
    this.markersAndRoute.setTourVisible(false);
  }

  public setTourSpeed(mult: number): void {
    this.tourSpeed = Math.max(0.5, Math.min(3, mult));
  }

  private easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  private projectLabels(): void {
    const width = this.renderer.domElement.clientWidth;
    const height = this.renderer.domElement.clientHeight;
    if (!width || !height) return;

    if (this.isFlipped180) {
      this.callbacks.onLabelsUpdate([], []);
      return;
    }

    const stopOrderMap = new Map<string, number>();
    let visitNum = 0;
    this.activeStops.forEach((s) => {
      if (s.isHotelOrigin) {
        stopOrderMap.set(s.id, 0);
      } else {
        visitNum++;
        stopOrderMap.set(s.id, visitNum);
      }
    });

    const tmp = new THREE.Vector3();
    const pins: ProjectedPinLabel[] = [];
    for (const rec of this.markersAndRoute.pinRecords) {
      tmp.copy(rec.anchorWorldLocal);
      this.boardGroup.localToWorld(tmp);
      const dist = this.camera.position.distanceTo(tmp);
      tmp.project(this.camera);

      const visible = tmp.z > -1 && tmp.z < 1 && tmp.x >= -1.05 && tmp.x <= 1.05 && tmp.y >= -1.05 && tmp.y <= 1.05;
      const mapped = stopOrderMap.get(rec.landmark.id);
      pins.push({
        id: rec.landmark.id,
        shortName: rec.landmark.shortName,
        x: (tmp.x * 0.5 + 0.5) * width,
        y: (-tmp.y * 0.5 + 0.5) * height,
        visible,
        category: rec.landmark.category,
        isHotel: Boolean(rec.landmark.isHotelOrigin),
        stopIndex: rec.landmark.isHotelOrigin ? null : (mapped ?? null),
        isSelected: rec.landmark.id === this.selectedLandmarkId,
        elevationM: rec.landmark.elevationM,
        distanceToCamera: dist,
      });
    }

    const legs: ProjectedLegLabel[] = [];
    if (this.activeSummary) {
      this.activeSummary.legs.forEach((leg, idx) => {
        const mid = leg.waypointsWorld[Math.floor(leg.waypointsWorld.length / 2)];
        if (!mid) return;
        tmp.set(mid.x, mid.y + 1.5, mid.z);
        this.boardGroup.localToWorld(tmp);
        tmp.project(this.camera);
        const visible = tmp.z > -1 && tmp.z < 1 && tmp.x >= -1 && tmp.x <= 1 && tmp.y >= -1 && tmp.y <= 1;
        legs.push({
          id: `${leg.fromId}->${leg.toId}-${idx}`,
          text: `${leg.distanceKm.toFixed(1)} km · ${leg.travelMinutes}p`,
          x: (tmp.x * 0.5 + 0.5) * width,
          y: (-tmp.y * 0.5 + 0.5) * height,
          visible,
        });
      });
    }

    this.callbacks.onLabelsUpdate(pins, legs);
  }

  private emitTelemetry(nowMs: number): void {
    if (nowMs - this.lastTelemetryTime < 90) return;
    this.lastTelemetryTime = nowMs;

    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    const azimuthDeg = ((spherical.theta * 180) / Math.PI + 360) % 360;
    const pitchDeg = Math.round(90 - (spherical.phi * 180) / Math.PI);

    this.callbacks.onTelemetryUpdate({
      azimuthDeg,
      pitchDeg: Math.max(0, Math.min(90, pitchDeg)),
      is2D: this.is2D,
      isFlipped180: this.isFlipped180,
      isAutoRotate: this.controls.autoRotate,
    });
  }

  private animate = (): void => {
    if (this.isDisposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const delta = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;
    const now = performance.now();

    // Update 180° physical board flip animation
    if (this.flipAnim) {
      const t = Math.min(1, (now - this.flipAnim.start) / this.flipAnim.duration);
      const eased = this.easeInOutCubic(t);
      this.boardGroup.rotation.x = this.flipAnim.fromX + (this.flipAnim.toX - this.flipAnim.fromX) * eased;
      if (t >= 1) this.flipAnim = null;
    }

    // Update scripted camera transition
    if (this.cameraAnim) {
      const t = Math.min(1, (now - this.cameraAnim.startTime) / this.cameraAnim.durationMs);
      const eased = this.easeInOutCubic(t);
      this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, eased);
      this.controls.target.lerpVectors(this.cameraAnim.fromTarget, this.cameraAnim.toTarget, eased);
      if (t >= 1) this.cameraAnim = null;
    }

    // Update 3D roadmap fly-through tour
    if (this.tourActive && !this.tourPaused) {
      const legCount = Math.max(1, this.activeStops.length - 1);
      const baseRate = 0.22 / legCount;
      this.tourProgress = Math.min(1, this.tourProgress + delta * baseRate * this.tourSpeed);
      const state = this.markersAndRoute.setTourTravelerAt(this.tourProgress);
      if (state) {
        const desiredTarget = new THREE.Vector3(state.position.x, state.position.y + 1.5, state.position.z);
        const backOffset = state.tangent.clone().multiplyScalar(-34);
        const desiredPos = new THREE.Vector3(
          state.position.x + backOffset.x,
          state.position.y + 26,
          state.position.z + backOffset.z
        );
        this.camera.position.lerp(desiredPos, 0.06);
        this.controls.target.lerp(desiredTarget, 0.09);

        const approxStopIdx = Math.min(
          this.activeStops.length - 1,
          Math.floor(this.tourProgress * legCount + 0.08)
        );
        if (approxStopIdx !== this.tourLastAnnouncedStop) {
          this.tourLastAnnouncedStop = approxStopIdx;
          this.callbacks.onTourProgress?.(this.tourProgress, approxStopIdx, false);
        } else {
          this.callbacks.onTourProgress?.(this.tourProgress, approxStopIdx, false);
        }
      }
      if (this.tourProgress >= 1) {
        this.tourActive = false;
        this.callbacks.onTourProgress?.(1, this.activeStops.length - 1, true);
      }
    }

    // Subtle mist drift
    this.mistPoints.rotation.y = elapsed * 0.012;

    this.waterAndRoads.update(elapsed);
    this.foliageAndLandmarks.update(elapsed);
    this.markersAndRoute.update(elapsed);

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.projectLabels();
    this.emitTelemetry(now);
  };

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointermove', this.handlePointerMove);

    this.controls.dispose();
    this.terrain.dispose();
    this.waterAndRoads.dispose();
    this.foliageAndLandmarks.dispose();
    this.markersAndRoute.dispose();
    this.mistPoints.geometry.dispose();
    (this.mistPoints.material as THREE.Material).dispose();
    this.renderer.dispose();
    el.remove();
  }
}
