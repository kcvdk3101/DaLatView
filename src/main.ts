import { HOME_HOTEL_ID, LANDMARK_MAP, PRESET_ROADMAPS } from './data/dalatGeodata';
import { DalatSceneManager } from './engine/DalatSceneManager';
import { liveRoutingService } from './roadmap/liveRoutingService';
import {
  buildRoadmapSummary,
  decodeRoadmapHash,
  encodeRoadmapHash,
  ensureHotelOrigin,
  formatFull3N2DMarkdown,
  formatRoadmapMarkdown,
  optimizeRoadmapOrder,
} from './roadmap/roadmapLogic';
import './styles/main.css';
import { CameraTelemetry, Landmark, PresetStopNote, TimeOfDay, TransportMode } from './types';
import { AppUI } from './ui/AppUI';

const canvasContainer = document.getElementById('canvas-container')!;
const labelsLayer = document.getElementById('labels-layer')!;
const uiRoot = document.getElementById('ui-root')!;

const decoded = decodeRoadmapHash(window.location.hash);
const defaultPreset = PRESET_ROADMAPS[0];

let activePresetId: string | null = decoded ? decoded.presetId : defaultPreset.id;
let stopIds: string[] = decoded ? ensureHotelOrigin(decoded.stopIds) : [...defaultPreset.stopIds];
let mode: TransportMode = decoded ? decoded.mode : defaultPreset.mode;
let startMinutes: number = decoded ? decoded.startMinutes : defaultPreset.startMinutes;
let selectedLandmarkId: string | null = null;
let timeOfDay: TimeOfDay = 'day';
let quickSelectMode = true;
let showLabels = true;
let tourActive = false;
let tourPaused = false;
let tourSpeed = 1;
let tourProgress = 0;
let tourCurrentStopName: string | null = null;
let telemetry: CameraTelemetry = {
  azimuthDeg: 0,
  pitchDeg: 35,
  is2D: false,
  isFlipped180: false,
  isAutoRotate: false,
  interactionMode: 'pan',
};

function getStops(): Landmark[] {
  return ensureHotelOrigin(stopIds)
    .map((id) => LANDMARK_MAP[id])
    .filter(Boolean);
}

function getActiveStopNotes(): Record<string, PresetStopNote> | undefined {
  if (!activePresetId) return undefined;
  return PRESET_ROADMAPS.find((p) => p.id === activePresetId)?.stopNotes;
}

function persistHash(): void {
  const nextHash = encodeRoadmapHash(stopIds, mode, startMinutes, activePresetId);
  if (window.location.hash !== nextHash) {
    history.replaceState(null, '', nextHash);
  }
}

let sceneManager!: DalatSceneManager;
let ui!: AppUI;
let prefetchTimer: number | null = null;

function cancelPendingPrefetch(): void {
  if (prefetchTimer !== null) {
    window.clearTimeout(prefetchTimer);
    prefetchTimer = null;
  }
}

function runLiveRoutePrefetch(): void {
  const stops = getStops();
  const returnLoop = stops.length > 1 ? [...stops, LANDMARK_MAP[HOME_HOTEL_ID]] : stops;
  if (!liveRoutingService.hasUncachedLegs(returnLoop)) return;
  void liveRoutingService.prefetchStops(returnLoop, mode, () => syncAll(false));
}

function triggerLiveRoutePrefetch(immediate = false): void {
  cancelPendingPrefetch();
  if (immediate) {
    runLiveRoutePrefetch();
    return;
  }
  // Debounce stop toggles/reorders so rapid clicks burn 0 extra ORS requests
  prefetchTimer = window.setTimeout(() => {
    prefetchTimer = null;
    runLiveRoutePrefetch();
  }, 550);
}

function syncAll(prefetch = true, immediatePrefetch = false): void {
  stopIds = ensureHotelOrigin(stopIds);
  const stops = getStops();
  const summary = buildRoadmapSummary(
    stops,
    startMinutes,
    mode,
    getActiveStopNotes(),
    liveRoutingService.getCachedMap()
  );
  persistHash();

  if (sceneManager) {
    sceneManager.updateRoadmap(stops, summary, selectedLandmarkId);
  }
  ui.render({
    stops,
    summary,
    selectedLandmarkId,
    activePresetId,
    timeOfDay,
    mode,
    startMinutes,
    quickSelectMode,
    showLabels,
    telemetry,
    tourActive,
    tourPaused,
    tourSpeed,
    tourCurrentStopName,
    tourProgress,
    routingStatus: liveRoutingService.getStatus(),
  });

  if (prefetch) {
    triggerLiveRoutePrefetch(immediatePrefetch);
  }
}

function toggleStop(id: string): void {
  const lm = LANDMARK_MAP[id];
  if (!lm) return;
  if (lm.isHotelOrigin) {
    selectedLandmarkId = id;
    sceneManager.focusLandmark(lm);
    syncAll(false);
    return;
  }
  activePresetId = null;
  const idx = stopIds.indexOf(id);
  if (idx !== -1) {
    stopIds.splice(idx, 1);
    ui.showToast(`Đã bỏ "${lm.shortName}"`);
  } else {
    stopIds.push(id);
    ui.showToast(`✓ Đã thêm "${lm.shortName}"`);
  }
  selectedLandmarkId = id;
  syncAll();
}

ui = new AppUI(uiRoot, labelsLayer, {
  onToggleStop: toggleStop,
  onSelectLandmark: (id) => {
    selectedLandmarkId = id;
    syncAll(false);
  },
  onFocusLandmark: (id) => {
    const lm = LANDMARK_MAP[id];
    if (lm) sceneManager.focusLandmark(lm);
  },
  onMoveStop: (fromIdx, toIdx) => {
    if (fromIdx < 1 || toIdx < 1 || toIdx >= stopIds.length) return;
    activePresetId = null;
    const [moved] = stopIds.splice(fromIdx, 1);
    stopIds.splice(toIdx, 0, moved);
    syncAll();
  },
  onRemoveStop: (id) => {
    if (id === HOME_HOTEL_ID) return;
    activePresetId = null;
    stopIds = stopIds.filter((s) => s !== id);
    syncAll();
  },
  onClearStops: () => {
    activePresetId = null;
    stopIds = [HOME_HOTEL_ID];
    selectedLandmarkId = null;
    sceneManager.stopTour();
    tourActive = false;
    tourPaused = false;
    ui.showToast('Đã làm mới — giữ gốc Greenview Hotel');
    syncAll(false);
  },
  onOptimize: () => {
    const currentStops = getStops();
    if (currentStops.length < 3) return;
    const before = buildRoadmapSummary(currentStops, startMinutes, mode, undefined, liveRoutingService.getCachedMap());
    const optimized = optimizeRoadmapOrder(currentStops, true);
    const after = buildRoadmapSummary(optimized, startMinutes, mode, undefined, liveRoutingService.getCachedMap());
    stopIds = optimized.map((s) => s.id);
    activePresetId = null;
    const saved = Math.max(0, Number((before.totalDistanceKm - after.totalDistanceKm).toFixed(1)));
    ui.showToast(
      saved > 0.1 ? `✨ Tối ưu xong! Tiết kiệm ${saved} km` : '✨ Thứ tự đã tối ưu nhất!'
    );
    syncAll();
  },
  onApplyPreset: (presetId) => {
    const preset = PRESET_ROADMAPS.find((p) => p.id === presetId);
    if (!preset) return;
    sceneManager.stopTour();
    tourActive = false;
    stopIds = ensureHotelOrigin(preset.stopIds);
    mode = preset.mode;
    startMinutes = preset.startMinutes;
    activePresetId = preset.id;
    selectedLandmarkId = null;
    ui.showToast(`🛵 ${preset.title}`);
    syncAll();
  },
  onChangeMode: (nextMode) => {
    mode = nextMode;
    // Mode-agnostic route cache: switching Xe máy ↔ Ô tô uses 0 extra ORS calls
    syncAll(false);
  },
  onChangeStartTime: (mins) => {
    startMinutes = mins;
    syncAll(false);
  },
  onChangeTimeOfDay: (tod) => {
    timeOfDay = tod;
    sceneManager.setTimeOfDay(tod);
    syncAll(false);
  },
  onToggleQuickSelect: (enabled) => {
    quickSelectMode = enabled;
    ui.showToast(enabled ? 'Chạm ghim thêm ngay' : 'Chạm ghim xem chi tiết');
  },
  onToggleLabels: () => {
    showLabels = !showLabels;
    syncAll(false);
  },
  onRotateBy: (deltaRad) => sceneManager.rotateByAngle(deltaRad),
  onSnapCardinal: (dir) => sceneManager.snapToCardinal(dir),
  onZoomBy: (factor) => sceneManager.zoomBy(factor),
  onToggleTilt2D3D: () => {
    const is2D = sceneManager.toggleTilt2D3D();
    ui.showToast(is2D ? '📐 Góc nhìn 2D' : '⛰ Góc nhìn 3D');
  },
  onToggleFlip180: () => {
    const flipped = sceneManager.toggleFlipBoard180();
    selectedLandmarkId = null;
    ui.showToast(flipped ? '🔄 Mặt sau bản vẽ' : '🗺 Mặt địa hình 3D');
    syncAll(false);
  },
  onToggleAutoRotate: () => {
    const next = !telemetry.isAutoRotate;
    sceneManager.setAutoRotate(next);
    telemetry = { ...telemetry, isAutoRotate: next };
    ui.updateTelemetry(telemetry);
  },
  onToggleInteractionMode: () => handleToggleInteractionMode(),
  onResetView: () => sceneManager.resetView(),
  onStartTour: () => {
    if (sceneManager.startTour()) {
      tourActive = true;
      tourPaused = false;
      tourProgress = 0;
      tourCurrentStopName = getStops()[0]?.shortName ?? null;
      syncAll(false);
    }
  },
  onTogglePauseTour: () => {
    tourPaused = sceneManager.togglePauseTour();
    syncAll(false);
  },
  onStopTour: () => {
    sceneManager.stopTour();
    tourActive = false;
    tourPaused = false;
    tourProgress = 0;
    sceneManager.resetView();
    syncAll(false);
  },
  onChangeTourSpeed: (mult) => {
    tourSpeed = mult;
    sceneManager.setTourSpeed(mult);
    syncAll(false);
  },
  onChartHover: (pt) => sceneManager.setHoverChartPoint(pt),
  onCopyMarkdown: async () => {
    const summary = buildRoadmapSummary(
      getStops(),
      startMinutes,
      mode,
      getActiveStopNotes(),
      liveRoutingService.getCachedMap()
    );
    const presetTitle = PRESET_ROADMAPS.find((p) => p.id === activePresetId)?.title ?? 'Lộ Trình Đà Lạt';
    const md = formatRoadmapMarkdown(summary, presetTitle);
    try {
      await navigator.clipboard.writeText(md);
      ui.showToast('📋 Đã sao chép lịch trình!');
    } catch {
      ui.showToast('Nhấn Xuất 3N2Đ để tải file .md');
    }
  },
  onDownload3N2DMarkdown: () => {
    const md = formatFull3N2DMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'da-lat-3n2d-15-diem-greenview.md';
    a.click();
    URL.revokeObjectURL(url);
    ui.showToast('📘 Đã tải file da-lat-3n2d-15-diem-greenview.md');
  },
  onMobileSheetModeChange: (sheetMode) => {
    sceneManager?.setMobileSheetMode(sheetMode);
  },
  onSaveOrsApiKey: (key) => {
    liveRoutingService.setApiKey(key);
    ui.showToast('🔑 Đã lưu ORS Key — đang tải gom chặng tiết kiệm...');
    syncAll(true, true);
  },
  onClearOrsApiKey: () => {
    liveRoutingService.clearApiKey();
    ui.showToast('Đã xóa ORS Key — dùng tuyến lưu sẵn / OSRM');
    syncAll(false);
  },
  onRefreshLiveRoutes: () => {
    // Preserve already-cached ORS legs; only retry missing or OSRM fallback legs
    liveRoutingService.clearCache(true);
    ui.showToast('↻ Chỉ tải các chặng thiếu để tiết kiệm ORS...');
    syncAll(true, true);
  },
  onToggleOrsEconomy: (paused) => {
    liveRoutingService.setEconomyPause(paused);
    ui.showToast(
      paused
        ? '🔒 Đã khóa tiết kiệm: 0 lượt gọi ORS mới'
        : '⚡ Đã bật lại tự tải chặng thiếu từ ORS'
    );
    syncAll(!paused, !paused);
  },
});

function handleToggleInteractionMode(): void {
  const nextMode = sceneManager.toggleInteractionMode();
  telemetry = { ...telemetry, interactionMode: nextMode };
  ui.updateTelemetry(telemetry);
  ui.showToast(
    nextMode === 'pan'
      ? '✋ Chế độ Lia: kéo 1 ngón / chuột trái để di chuyển'
      : '🔄 Chế độ Xoay: kéo 1 ngón / chuột trái để xoay 3D'
  );
}

sceneManager = new DalatSceneManager(canvasContainer, {
  onPinClick: (id) => {
    if (quickSelectMode) toggleStop(id);
    else {
      selectedLandmarkId = id;
      syncAll(false);
    }
  },
  onCanvasInteract: () => {
    if (ui.collapseMobileSheetQuietly()) {
      sceneManager.setMobileSheetMode('peek', false);
    }
  },
  onLabelsUpdate: (pins, legs) => {
    ui.updateProjectedLabels(pins, legs, showLabels && !telemetry.isFlipped180);
  },
  onTelemetryUpdate: (next) => {
    telemetry = next;
    ui.updateTelemetry(next);
  },
  onTourProgress: (progress, stopIdx, finished) => {
    tourProgress = progress;
    const stops = getStops();
    tourCurrentStopName = stopIdx !== null && stops[stopIdx] ? stops[stopIdx].shortName : null;
    if (finished) {
      tourActive = false;
      tourPaused = false;
      ui.showToast('🎉 Hoàn thành bay mô phỏng lộ trình!');
      syncAll(false);
    } else {
      ui.updateTourStatus(progress, tourCurrentStopName);
    }
  },
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === 'r' || e.key === 'R') sceneManager.resetView();
  else if (e.key === 'f' || e.key === 'F') {
    const flipped = sceneManager.toggleFlipBoard180();
    selectedLandmarkId = null;
    ui.showToast(flipped ? '🔄 Mặt sau bản vẽ' : '🗺 Mặt địa hình 3D');
    syncAll(false);
  } else if (e.key === '2' || e.key === '3') {
    const is2D = sceneManager.toggleTilt2D3D();
    ui.showToast(is2D ? '📐 Góc nhìn 2D' : '⛰ Góc nhìn 3D');
  } else if (e.key === 'm' || e.key === 'M') {
    handleToggleInteractionMode();
  } else if (e.key === 'Escape') {
    selectedLandmarkId = null;
    syncAll(false);
  }
});

syncAll(true, true);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    cancelPendingPrefetch();
    sceneManager.dispose();
  });
}
