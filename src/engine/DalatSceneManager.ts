import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { BOARD_HALF_SIZE, latLngToWorld, sampleWorldHeight } from '../data/dalatGeodata';
import {
  CameraInteractionMode,
  CameraTelemetry,
  Landmark,
  ProjectedLegLabel,
  ProjectedPinLabel,
  RoadmapSummary,
  TimeOfDay,
} from '../types';
import { buildFoliageAndLandmarks } from './foliageAndLandmarks';
import { buildMarkersAndRoute } from './markersAndRoute';
import { AdaptiveFpsController, QualityProfile, resolveQualityProfile } from './qualityProfile';
import { buildDalatTerrain } from './terrainBuilder';
import { buildWaterAndRoads } from './waterAndRoads';

export { AdaptiveFpsController, resolveQualityProfile } from './qualityProfile';
export type { QualityProfile } from './qualityProfile';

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

export const CAS_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSharpness: { value: 0.32 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uSharpness;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 a = texture2D(tDiffuse, vUv + vec2(0.0, -texel.y)).rgb;
      vec3 b = texture2D(tDiffuse, vUv + vec2(-texel.x, 0.0)).rgb;
      vec3 d = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;

      vec3 minRGB = min(min(a, b), min(d, min(e, c)));
      vec3 maxRGB = max(max(a, b), max(d, max(e, c)));
      vec3 amp = sqrt(clamp(min(minRGB, 1.0 - maxRGB) / max(maxRGB, vec3(1e-4)), 0.0, 1.0));
      float peak = -1.0 / mix(8.0, 5.0, clamp(uSharpness, 0.0, 1.0));
      vec3 w = amp * peak;

      vec3 sharpened = (c + (a + b + d + e) * w) / (1.0 + 4.0 * w);
      gl_FragColor = vec4(clamp(sharpened, 0.0, 1.0), 1.0);
    }
  `,
};

export const SKY_THEMES: Record<TimeOfDay, SkyTheme> = {
  dawn: {
    bg: '#1c2b43',
    fog: '#5e6b85',
    fogDensity: 0.0015,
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
    fogDensity: 0.00055,
    hemiSky: '#e8f6ff',
    hemiGround: '#355942',
    hemiIntensity: 1.25,
    sunColor: '#fff7e6',
    sunIntensity: 2.12,
    sunPos: [95, 138, 92],
    fillColor: '#8ad0ff',
    fillIntensity: 0.72,
  },
  sunset: {
    bg: '#1b1429',
    fog: '#4a2b3d',
    fogDensity: 0.0014,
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
    fogDensity: 0.0014,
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
  onCanvasInteract?: () => void;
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
  private controls: MapControls;
  private interactionMode: CameraInteractionMode = 'pan';
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private outputPass: OutputPass | null = null;
  private casPass: ShaderPass | null = null;
  private highSharpnessEnabled = false;
  private qualityProfile: QualityProfile;
  private adaptiveFps: AdaptiveFpsController;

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
  private isPointerDown = false;
  private didNotifyInteractThisDrag = false;
  private activeTouchIds = new Set<number>();
  private lastTouchTapTime = 0;
  private lastTouchTapPos = { x: 0, y: 0 };
  private doubleTapZoomActive = false;
  private didDoubleTapZoom = false;
  private lastTouchY = 0;
  private heldPanKeys = new Set<string>();
  private tmpPanOffset = new THREE.Vector3();
  private tmpPanForward = new THREE.Vector3();
  private tmpPanRight = new THREE.Vector3();
  private tmpClampDelta = new THREE.Vector3();
  private static readonly WORLD_UP = new THREE.Vector3(0, 1, 0);
  private static readonly PAN_KEY_CODES = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
  ]);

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
    const isMobile =
      width < 1024 ||
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    this.qualityProfile = resolveQualityProfile(isMobile, window.devicePixelRatio || 1);
    const pixelRatio = this.qualityProfile.maxDpr;
    this.adaptiveFps = new AdaptiveFpsController(
      this.qualityProfile.minDpr,
      this.qualityProfile.maxDpr,
      pixelRatio
    );

    this.camera = new THREE.PerspectiveCamera(aspect < 0.85 ? 48 : 42, aspect, 0.5, 1600);
    const frame = this.getDefault3DFraming();
    this.camera.position.copy(frame.pos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.controls = new MapControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;
    this.controls.panSpeed = 1.05;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 1.15;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 680;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minPolarAngle = 0.04;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.target.copy(frame.target);
    this.applyControlBindings();

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight(dayTheme.hemiSky, dayTheme.hemiGround, dayTheme.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(dayTheme.sunColor, dayTheme.sunIntensity);
    this.sunLight.position.set(...dayTheme.sunPos);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(
      this.qualityProfile.shadowMapSize,
      this.qualityProfile.shadowMapSize
    );
    this.sunLight.shadow.camera.near = 40;
    this.sunLight.shadow.camera.far = 350;
    const d = 120;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00018;
    this.sunLight.shadow.normalBias = 0.06;
    this.sunLight.shadow.radius = 1.6;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(dayTheme.fillColor, dayTheme.fillIntensity);
    this.fillLight.position.set(-100, 68, -90);
    this.scene.add(this.fillLight);

    // Soft floating highland mist particles around outer perimeter only
    this.mistPoints = this.createMistParticles();
    this.scene.add(this.mistPoints);

    // Unified rotatable/flippable 3D maquette board
    this.boardGroup = new THREE.Group();
    this.boardGroup.name = 'DalatMaquetteBoard';
    this.scene.add(this.boardGroup);

    this.terrain = buildDalatTerrain({ segments: this.qualityProfile.terrainSegments });
    this.waterAndRoads = buildWaterAndRoads();
    this.foliageAndLandmarks = buildFoliageAndLandmarks({
      castInstancedShadows: this.qualityProfile.castInstancedShadows,
    });
    this.markersAndRoute = buildMarkersAndRoute();

    this.boardGroup.add(
      this.terrain.terrainGroup,
      this.waterAndRoads.group,
      this.foliageAndLandmarks.group,
      this.markersAndRoute.markersGroup,
      this.markersAndRoute.routeGroup
    );

    // Desktop defaults to WebGL2 MSAA EffectComposer + OutputPass + subtle FidelityFX CAS
    this.highSharpnessEnabled = this.qualityProfile.enableCas && this.renderer.capabilities.isWebGL2;
    if (this.highSharpnessEnabled) {
      this.initPostProcessing(width, height, pixelRatio);
    }

    this.attachEvents();
    this.animate();
  }

  private initPostProcessing(width: number, height: number, pixelRatio: number): void {
    if (this.composer || !this.renderer.capabilities.isWebGL2) return;
    const samples = Math.min(4, this.renderer.capabilities.maxSamples || 4);
    const renderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples,
    });
    const composer = new EffectComposer(this.renderer, renderTarget);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    const outputPass = new OutputPass();
    const casPass = new ShaderPass(CAS_SHADER);
    casPass.uniforms.uResolution.value.set(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio))
    );
    casPass.uniforms.uSharpness.value = 0.32;

    composer.addPass(renderPass);
    composer.addPass(outputPass);
    composer.addPass(casPass);

    this.composer = composer;
    this.renderPass = renderPass;
    this.outputPass = outputPass;
    this.casPass = casPass;
  }

  public isHighSharpnessEnabled(): boolean {
    return this.highSharpnessEnabled;
  }

  public setHighSharpness(enabled: boolean): void {
    if (enabled && this.renderer.capabilities.isWebGL2) {
      if (!this.composer) {
        const width = this.container.clientWidth || window.innerWidth;
        const height = this.container.clientHeight || window.innerHeight;
        const pixelRatio = this.adaptiveFps.getCurrentDpr();
        this.initPostProcessing(width, height, pixelRatio);
      }
      this.highSharpnessEnabled = true;
    } else {
      this.highSharpnessEnabled = false;
    }
  }

  private applyPixelRatio(dpr: number, width?: number, height?: number): void {
    const w = width ?? (this.container.clientWidth || window.innerWidth);
    const h = height ?? (this.container.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.casPass) {
      this.casPass.uniforms.uResolution.value.set(
        Math.max(1, Math.floor(w * dpr)),
        Math.max(1, Math.floor(h * dpr))
      );
    }
  }

  private createMistParticles(): THREE.Points {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const radius = 104 + Math.random() * 50;
      const angle = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 4 + Math.random() * 14;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e0f2fe',
      size: 3.6,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'HighlandMist';
    return pts;
  }

  private applyControlBindings(): void {
    if (this.is2D) {
      this.controls.enableRotate = false;
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    } else if (this.interactionMode === 'pan') {
      this.controls.enableRotate = true;
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    } else {
      this.controls.enableRotate = true;
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
  }

  public setInteractionMode(mode: CameraInteractionMode): CameraInteractionMode {
    this.interactionMode = mode;
    if (mode === 'rotate' && this.is2D) {
      this.is2D = false;
      const scale = this.getAspectScale();
      const offset = this.camera.position.clone().sub(this.controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.phi = 0.68;
      spherical.radius = Math.min(this.controls.maxDistance, Math.max(85, Math.min(spherical.radius, 250 * scale)));
      offset.setFromSpherical(spherical);
      this.animateCameraTo(this.controls.target.clone().add(offset), this.controls.target.clone(), 520);
    }
    this.applyControlBindings();
    this.lastTelemetryTime = 0;
    this.emitTelemetry(performance.now());
    return this.interactionMode;
  }

  public toggleInteractionMode(): CameraInteractionMode {
    return this.setInteractionMode(this.interactionMode === 'pan' ? 'rotate' : 'pan');
  }

  private clampControlsTarget(): void {
    const t = this.controls.target;
    const clampedX = Math.max(-BOARD_HALF_SIZE, Math.min(BOARD_HALF_SIZE, t.x));
    const clampedY = Math.max(0, Math.min(26, t.y));
    const clampedZ = Math.max(-BOARD_HALF_SIZE, Math.min(BOARD_HALF_SIZE, t.z));
    this.tmpClampDelta.set(clampedX - t.x, clampedY - t.y, clampedZ - t.z);
    if (this.tmpClampDelta.lengthSq() > 0) {
      this.controls.target.add(this.tmpClampDelta);
      this.camera.position.add(this.tmpClampDelta);
    }
  }

  private attachEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerCancel);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('wheel', this.handleWheel, { passive: true });
    el.addEventListener('dblclick', this.handleDoubleClick);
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

  public setMobileSheetMode(sheetMode: 'peek' | 'half' | 'full', animateFraming = true): void {
    if (this.mobileSheetMode === sheetMode) return;
    this.mobileSheetMode = sheetMode;
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 1024;
    if (!animateFraming || !isNarrow || this.tourActive) return;
    const f = this.isFlipped180 ? this.getFlip180Framing() : this.getDefault3DFraming();
    this.animateCameraTo(f.pos, f.target, 380);
  }

  private handleResize = (): void => {
    if (this.isDisposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    const pixelRatio = Math.min(
      Math.min(window.devicePixelRatio || 1, this.qualityProfile.maxDpr),
      this.adaptiveFps.getCurrentDpr()
    );
    this.camera.fov = aspect < 0.85 ? 48 : 42;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.applyPixelRatio(pixelRatio, width, height);
  };

  private handleWheel = (): void => {
    this.cameraAnim = null;
    this.callbacks.onCanvasInteract?.();
  };

  private handleDoubleClick = (e: MouseEvent): void => {
    if (this.isFlipped180 || this.tourActive) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    // Ignore double-click on landmark pins so toggling a pin never jolts the camera
    if (this.raycaster.intersectObjects(this.markersAndRoute.hitMeshes, false).length > 0) return;

    const hits = this.raycaster.intersectObject(this.terrain.terrainMesh, false);
    if (hits.length === 0) return;

    this.stopTour();
    const hitPt = hits[0].point;
    const nextTarget = new THREE.Vector3(
      Math.max(-BOARD_HALF_SIZE, Math.min(BOARD_HALF_SIZE, hitPt.x)),
      Math.max(0, Math.min(26, hitPt.y)),
      Math.max(-BOARD_HALF_SIZE, Math.min(BOARD_HALF_SIZE, hitPt.z))
    );
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextDist = Math.max(this.controls.minDistance, offset.length() * 0.6);
    offset.setLength(nextDist);
    this.animateCameraTo(nextTarget.clone().add(offset), nextTarget, 380);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    ) {
      return;
    }
    if (DalatSceneManager.PAN_KEY_CODES.has(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      this.heldPanKeys.add(e.code);
      this.callbacks.onCanvasInteract?.();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldPanKeys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.heldPanKeys.clear();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.isPointerDown = true;
    this.didNotifyInteractThisDrag = false;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    // Cancel scripted camera fly-through transitions when user grabs camera manually
    this.cameraAnim = null;

    if (e.pointerType === 'touch') {
      this.activeTouchIds.add(e.pointerId);
      if (this.activeTouchIds.size > 1 && this.doubleTapZoomActive) {
        this.doubleTapZoomActive = false;
        this.controls.enabled = true;
      } else if (this.activeTouchIds.size === 1) {
        const now = performance.now();
        const dt = now - this.lastTouchTapTime;
        const dist = Math.hypot(e.clientX - this.lastTouchTapPos.x, e.clientY - this.lastTouchTapPos.y);
        if (dt > 0 && dt < 320 && dist < 28) {
          this.doubleTapZoomActive = true;
          this.didDoubleTapZoom = true;
          this.lastTouchY = e.clientY;
          this.controls.enabled = false;
          this.lastTouchTapTime = 0;
          this.callbacks.onCanvasInteract?.();
        } else {
          this.didDoubleTapZoom = false;
          this.lastTouchTapTime = now;
          this.lastTouchTapPos = { x: e.clientX, y: e.clientY };
        }
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.doubleTapZoomActive && e.pointerType === 'touch') {
      const dy = e.clientY - this.lastTouchY;
      this.lastTouchY = e.clientY;
      const offset = this.tmpPanOffset.copy(this.camera.position).sub(this.controls.target);
      const len = offset.length();
      const nextLen = Math.max(
        this.controls.minDistance,
        Math.min(this.controls.maxDistance, len * Math.exp(dy * 0.0065))
      );
      offset.setLength(nextLen);
      this.camera.position.copy(this.controls.target).add(offset);
      return;
    }

    if (this.isPointerDown && !this.didNotifyInteractThisDrag) {
      const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (moved > 10) {
        this.didNotifyInteractThisDrag = true;
        this.callbacks.onCanvasInteract?.();
      }
    }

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
      this.renderer.domElement.style.cursor = this.isPointerDown ? 'grabbing' : 'grab';
      this.callbacks.onPinHover?.(null);
    }
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    this.isPointerDown = false;
    this.didNotifyInteractThisDrag = false;
    if (e.pointerType === 'touch') {
      this.activeTouchIds.delete(e.pointerId);
      if (this.doubleTapZoomActive) {
        this.doubleTapZoomActive = false;
        this.controls.enabled = true;
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const wasDoubleTapZoom = this.didDoubleTapZoom;
    this.isPointerDown = false;
    this.didNotifyInteractThisDrag = false;
    if (e.pointerType === 'touch') {
      this.activeTouchIds.delete(e.pointerId);
      if (this.doubleTapZoomActive) {
        this.doubleTapZoomActive = false;
        this.controls.enabled = true;
      }
      if (this.activeTouchIds.size === 0) {
        this.didDoubleTapZoom = false;
      }
    }

    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (wasDoubleTapZoom || moved > 6 || this.isFlipped180) return; // Ignore orbit drags or clicks on underside blueprint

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
    mistMat.opacity = mode === 'dawn' ? 0.18 : mode === 'night' ? 0.05 : mode === 'sunset' ? 0.11 : 0.06;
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
    this.applyControlBindings();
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
    this.applyControlBindings();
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
    this.applyControlBindings();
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
      interactionMode: this.interactionMode,
    });
  }

  private animate = (): void => {
    if (this.isDisposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const rawDelta = this.clock.getDelta();
    const delta = Math.min(0.05, rawDelta);
    const adaptive = this.adaptiveFps.recordFrame(rawDelta);
    if (adaptive.changed) {
      this.applyPixelRatio(adaptive.dpr);
    }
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

    // Smooth WASD / Arrow-key panning along the XZ ground plane
    if (this.heldPanKeys.size > 0 && !this.tourActive) {
      this.cameraAnim = null;
      this.tmpPanOffset.copy(this.camera.position).sub(this.controls.target);
      const speed = Math.max(28, this.tmpPanOffset.length() * 0.72) * delta;
      this.tmpPanForward.copy(this.controls.target).sub(this.camera.position);
      this.tmpPanForward.y = 0;
      if (this.tmpPanForward.lengthSq() < 1e-6) this.tmpPanForward.set(0, 0, -1);
      else this.tmpPanForward.normalize();
      this.tmpPanRight.crossVectors(this.tmpPanForward, DalatSceneManager.WORLD_UP).normalize();

      this.tmpClampDelta.set(0, 0, 0);
      if (this.heldPanKeys.has('ArrowUp') || this.heldPanKeys.has('KeyW')) {
        this.tmpClampDelta.add(this.tmpPanForward);
      }
      if (this.heldPanKeys.has('ArrowDown') || this.heldPanKeys.has('KeyS')) {
        this.tmpClampDelta.sub(this.tmpPanForward);
      }
      if (this.heldPanKeys.has('ArrowRight') || this.heldPanKeys.has('KeyD')) {
        this.tmpClampDelta.add(this.tmpPanRight);
      }
      if (this.heldPanKeys.has('ArrowLeft') || this.heldPanKeys.has('KeyA')) {
        this.tmpClampDelta.sub(this.tmpPanRight);
      }
      if (this.tmpClampDelta.lengthSq() > 0) {
        this.tmpClampDelta.normalize().multiplyScalar(speed);
        this.controls.target.add(this.tmpClampDelta);
        this.camera.position.add(this.tmpClampDelta);
      }
    }

    // Subtle mist drift
    this.mistPoints.rotation.y = elapsed * 0.012;

    this.waterAndRoads.update(elapsed);
    this.foliageAndLandmarks.update(elapsed);
    this.markersAndRoute.update(elapsed);

    this.controls.update();
    if (!this.tourActive) {
      this.clampControlsTarget();
    }
    if (this.highSharpnessEnabled && this.composer) {
      this.composer.render(delta);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.projectLabels();
    this.emitTelemetry(now);
  };

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerCancel);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('wheel', this.handleWheel);
    el.removeEventListener('dblclick', this.handleDoubleClick);

    this.controls.dispose();
    this.terrain.dispose();
    this.waterAndRoads.dispose();
    this.foliageAndLandmarks.dispose();
    this.markersAndRoute.dispose();
    this.mistPoints.geometry.dispose();
    (this.mistPoints.material as THREE.Material).dispose();
    this.renderPass?.dispose();
    this.outputPass?.dispose();
    this.casPass?.dispose();
    this.composer?.dispose();
    this.renderPass = null;
    this.outputPass = null;
    this.casPass = null;
    this.composer = null;
    this.renderer.dispose();
    el.remove();
  }
}
