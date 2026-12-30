import {
  ACTIVITY_META,
  CATEGORY_META,
  DALAT_LANDMARKS,
  DIRECTION_META,
  HOME_HOTEL_ID,
  LANDMARK_MAP,
  PERIOD_META,
  PRESET_ROADMAPS,
  buildGoogleMapsUrl,
  buildMultiStopGoogleMapsUrl,
} from '../data/dalatGeodata';
import {
  formatCurrencyVnd,
  formatDurationVietnamese,
  formatMinutesToClock,
} from '../roadmap/roadmapLogic';
import {
  CameraTelemetry,
  DayPeriod,
  Landmark,
  LandmarkCategory,
  MobileSheetMode,
  MobileTab,
  ProjectedLegLabel,
  ProjectedPinLabel,
  RoadmapSummary,
  TimeOfDay,
  TransportMode,
} from '../types';

export interface RoutingStatusInfo {
  hasOrsKey: boolean;
  activeSource: 'local' | 'osrm' | 'ors';
  cachedLegCount: number;
  orsCachedCount: number;
  orsCallsToday: number;
  orsDailyLimit: number;
  economyPauseOrs: boolean;
  maskedKey: string | null;
  lastError: string | null;
}

export interface AppUIState {
  stops: Landmark[];
  summary: RoadmapSummary;
  selectedLandmarkId: string | null;
  activePresetId: string | null;
  timeOfDay: TimeOfDay;
  mode: TransportMode;
  startMinutes: number;
  quickSelectMode: boolean;
  showLabels: boolean;
  telemetry: CameraTelemetry;
  tourActive: boolean;
  tourPaused: boolean;
  tourSpeed: number;
  tourCurrentStopName: string | null;
  tourProgress: number;
  routingStatus: RoutingStatusInfo;
}

export interface AppUIHandlers {
  onToggleStop: (landmarkId: string) => void;
  onSelectLandmark: (landmarkId: string | null) => void;
  onFocusLandmark: (landmarkId: string) => void;
  onMoveStop: (fromIdx: number, toIdx: number) => void;
  onRemoveStop: (landmarkId: string) => void;
  onClearStops: () => void;
  onOptimize: () => void;
  onApplyPreset: (presetId: string) => void;
  onChangeMode: (mode: TransportMode) => void;
  onChangeStartTime: (minutes: number) => void;
  onChangeTimeOfDay: (tod: TimeOfDay) => void;
  onToggleQuickSelect: (enabled: boolean) => void;
  onToggleLabels: () => void;
  onRotateBy: (deltaRad: number) => void;
  onSnapCardinal: (dir: 'N' | 'E' | 'S' | 'W') => void;
  onZoomBy: (factor: number) => void;
  onToggleTilt2D3D: () => void;
  onToggleFlip180: () => void;
  onToggleAutoRotate: () => void;
  onToggleInteractionMode: () => void;
  onResetView: () => void;
  onStartTour: () => void;
  onTogglePauseTour: () => void;
  onStopTour: () => void;
  onChangeTourSpeed: (mult: number) => void;
  onChartHover: (pt: { x: number; y: number; z: number } | null) => void;
  onCopyMarkdown: () => void;
  onDownload3N2DMarkdown: () => void;
  onMobileSheetModeChange: (mode: MobileSheetMode) => void;
  onSaveOrsApiKey: (key: string) => void;
  onClearOrsApiKey: () => void;
  onRefreshLiveRoutes: () => void;
  onToggleOrsEconomy: (paused: boolean) => void;
}

export class AppUI {
  private uiRoot: HTMLElement;
  private labelsLayer: HTMLElement;
  private handlers: AppUIHandlers;

  private searchQuery = '';
  private categoryFilter: LandmarkCategory | 'all' = 'all';
  private dragIndex: number | null = null;
  private toastTimeout: number | null = null;
  private googleModalOpen = false;

  // Responsive mobile/tablet state (< 1024px)
  private mobileTab: MobileTab = 'roadmap';
  private mobileSheetMode: MobileSheetMode = 'half';

  private pinElements = new Map<string, HTMLButtonElement>();
  private legElements: HTMLDivElement[] = [];
  private leaderSvg: SVGSVGElement | null = null;
  private pinLeaderElements = new Map<string, { line: SVGLineElement; dot: SVGCircleElement }>();

  private topBarEl!: HTMLElement;
  private leftPanelEl!: HTMLElement;
  private rightPanelEl!: HTMLElement;
  private mobileQuickHudEl!: HTMLElement;
  private mobileBottomNavEl!: HTMLElement;
  private catalogListEl!: HTMLElement;
  private roadmapBodyEl!: HTMLElement;
  private kpiContainerEl!: HTMLElement;
  private elevationContainerEl!: HTMLElement;
  private toolbarContainerEl!: HTMLElement;
  private gimbalEl!: HTMLElement;
  private popoverEl!: HTMLElement;
  private googleModalEl!: HTMLElement;
  private tourBannerEl!: HTMLElement;
  private flipBannerEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private compassNeedleEl!: HTMLElement;
  private pitchReadoutEl!: HTMLElement;

  private latestState!: AppUIState;

  constructor(uiRoot: HTMLElement, labelsLayer: HTMLElement, handlers: AppUIHandlers) {
    this.uiRoot = uiRoot;
    this.labelsLayer = labelsLayer;
    this.handlers = handlers;
    this.buildShell();
    this.syncResponsiveClasses();
    window.addEventListener('resize', () => this.syncResponsiveClasses());
  }

  private buildShell(): void {
    this.uiRoot.innerHTML = '';

    this.topBarEl = document.createElement('div');
    this.topBarEl.className = 'top-bar';

    this.leftPanelEl = document.createElement('aside');
    this.leftPanelEl.className = 'side-panel left-panel glass-panel';

    this.rightPanelEl = document.createElement('aside');
    this.rightPanelEl.className = 'side-panel right-panel glass-panel';

    const visitTotal = DALAT_LANDMARKS.filter((l) => l.category === 'visit').length;
    const eatTotal = DALAT_LANDMARKS.filter((l) => l.category === 'eat').length;
    const drinkTotal = DALAT_LANDMARKS.filter((l) => l.category === 'drink').length;
    const userTotal = visitTotal + eatTotal + drinkTotal;

    // Left / Places Panel Header with explicit mobile expand/close buttons
    const leftHandle = this.createSheetHandle(`Danh sách ${userTotal} điểm`);
    const leftHeader = document.createElement('div');
    leftHeader.className = 'panel-header';
    leftHeader.innerHTML = `
      <div>
        <div class="panel-title">Danh Sách Của Bạn (${userTotal} điểm)</div>
        <div class="panel-subtitle">${visitTotal} đi · ${eatTotal} ăn · ${drinkTotal} uống + Greenview</div>
      </div>
    `;
    leftHeader.appendChild(this.createSheetHeaderActions());
    this.attachSheetSwipe(leftHandle);
    this.attachSheetSwipe(leftHeader);

    const catalogControls = document.createElement('div');
    catalogControls.className = 'catalog-controls';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'search-input';
    searchInput.placeholder = 'Tìm Tường hoa, Dinh I, Ri 79, Túi mơ to...';
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value.trim().toLowerCase();
      this.renderCatalogList();
    });

    const chipRow = document.createElement('div');
    chipRow.className = 'chip-row';
    const cats: Array<{ id: LandmarkCategory | 'all'; label: string }> = [
      { id: 'all', label: `Tất cả (${userTotal})` },
      { id: 'visit', label: `📸 Đi (${visitTotal})` },
      { id: 'eat', label: `🍜 Ăn (${eatTotal})` },
      { id: 'drink', label: `☕ Uống (${drinkTotal})` },
    ];
    cats.forEach((c) => {
      const btn = document.createElement('button');
      btn.className = `cat-chip ${c.id === 'all' ? 'active' : ''}`;
      btn.dataset.cat = c.id;
      btn.textContent = c.label;
      btn.onclick = () => {
        this.categoryFilter = c.id;
        chipRow.querySelectorAll('.cat-chip').forEach((el) => {
          el.classList.toggle('active', (el as HTMLElement).dataset.cat === c.id);
        });
        this.renderCatalogList();
      };
      chipRow.appendChild(btn);
    });

    const quickRow = document.createElement('label');
    quickRow.className = 'quick-mode-row';
    quickRow.innerHTML = `<span>Chạm ghim là thêm vào lộ trình</span>`;
    const quickCb = document.createElement('input');
    quickCb.type = 'checkbox';
    quickCb.checked = true;
    quickCb.onchange = () => this.handlers.onToggleQuickSelect(quickCb.checked);
    quickRow.appendChild(quickCb);

    catalogControls.append(searchInput, chipRow, quickRow);
    this.catalogListEl = document.createElement('div');
    this.catalogListEl.className = 'scroll-list';
    this.leftPanelEl.append(leftHandle, leftHeader, catalogControls, this.catalogListEl);

    // Right / Roadmap Panel Header with explicit mobile expand/close buttons
    const rightHandle = this.createSheetHandle('Lộ trình xe máy');
    const rightHeader = document.createElement('div');
    rightHeader.className = 'panel-header';
    rightHeader.innerHTML = `
      <div>
        <div class="panel-title">Lộ Trình Xe Máy (Sáng → Tối)</div>
        <div class="panel-subtitle">Từ Greenview Hotel · 56 Khe Sanh</div>
      </div>
    `;
    rightHeader.appendChild(this.createSheetHeaderActions());
    this.attachSheetSwipe(rightHandle);
    this.attachSheetSwipe(rightHeader);

    this.kpiContainerEl = document.createElement('div');
    this.kpiContainerEl.className = 'kpi-grid';

    this.toolbarContainerEl = document.createElement('div');
    this.toolbarContainerEl.className = 'route-toolbar';

    this.roadmapBodyEl = document.createElement('div');
    this.roadmapBodyEl.className = 'scroll-list';

    this.elevationContainerEl = document.createElement('div');
    this.elevationContainerEl.className = 'elevation-box';

    const footer = document.createElement('div');
    footer.className = 'roadmap-footer';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'footer-btn';
    copyBtn.textContent = '📋 Sao chép';
    copyBtn.onclick = () => this.handlers.onCopyMarkdown();

    const dlBtn = document.createElement('button');
    dlBtn.className = 'footer-btn';
    dlBtn.textContent = '📘 Xuất 3N2Đ';
    dlBtn.onclick = () => this.handlers.onDownload3N2DMarkdown();

    const clearBtn = document.createElement('button');
    clearBtn.className = 'footer-btn clear';
    clearBtn.textContent = '🗑 Làm mới';
    clearBtn.onclick = () => this.handlers.onClearStops();

    footer.append(copyBtn, dlBtn, clearBtn);

    this.rightPanelEl.append(
      rightHandle,
      rightHeader,
      this.kpiContainerEl,
      this.toolbarContainerEl,
      this.roadmapBodyEl,
      this.elevationContainerEl,
      footer
    );

    // Desktop Gimbal Dock
    this.gimbalEl = document.createElement('div');
    this.gimbalEl.className = 'gimbal-dock glass-panel';
    this.buildGimbalStatic();

    // Mobile & Tablet Floating Quick Map Controls (right edge, thumb-reachable + Zoom ＋/－!)
    this.mobileQuickHudEl = document.createElement('div');
    this.mobileQuickHudEl.className = 'mobile-quick-hud';
    const hudBtns: Array<{ text: string; title: string; role?: string; active?: boolean; onClick: () => void }> = [
      {
        text: '✋',
        title: 'Chuyển thao tác 1 ngón: Lia bản đồ ↔ Xoay 3D',
        role: 'm-interact',
        active: true,
        onClick: () => this.handlers.onToggleInteractionMode(),
      },
      { text: '＋', title: 'Phóng to sa bàn', onClick: () => this.handlers.onZoomBy(0.76) },
      { text: '－', title: 'Thu nhỏ sa bàn', onClick: () => this.handlers.onZoomBy(1.28) },
      { text: 'B', title: 'Hướng Bắc', onClick: () => this.handlers.onSnapCardinal('N') },
      { text: '↻', title: 'Xoay 90°', onClick: () => this.handlers.onRotateBy(Math.PI / 2) },
      { text: '2D', title: 'Lật góc 2D / 3D', role: 'm-tilt', onClick: () => this.handlers.onToggleTilt2D3D() },
      { text: '🔄', title: 'Lật mặt sa bàn 180°', role: 'm-flip', onClick: () => this.handlers.onToggleFlip180() },
      { text: '⌂', title: 'Toàn cảnh', onClick: () => this.handlers.onResetView() },
    ];
    hudBtns.forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'hud-circle-btn glass-panel';
      if (b.active) btn.classList.add('active');
      btn.title = b.title;
      btn.textContent = b.text;
      if (b.role) btn.dataset.role = b.role;
      btn.onclick = b.onClick;
      this.mobileQuickHudEl.appendChild(btn);
    });

    // Mobile & Tablet Bottom Tab Bar
    this.mobileBottomNavEl = document.createElement('nav');
    this.mobileBottomNavEl.className = 'mobile-bottom-nav glass-panel';
    const navTabs: Array<{ id: MobileTab; icon: string; label: string }> = [
      { id: 'roadmap', icon: '🛵', label: 'Lộ trình' },
      { id: 'places', icon: '📍', label: `${userTotal} Điểm` },
      { id: 'map', icon: '🗺', label: 'Xem 3D' },
    ];
    navTabs.forEach((t) => {
      const btn = document.createElement('button');
      btn.className = 'mobile-nav-btn';
      btn.dataset.tab = t.id;
      btn.innerHTML = `<span class="nav-icon">${t.icon}</span><span class="nav-label">${t.label}</span>`;
      btn.onclick = () => this.setMobileTab(t.id);
      this.mobileBottomNavEl.appendChild(btn);
    });

    // Popover, Google API Modal, Banners & Toast
    this.popoverEl = document.createElement('div');
    this.popoverEl.className = 'landmark-popover glass-panel';
    this.popoverEl.style.display = 'none';

    this.googleModalEl = document.createElement('div');
    this.googleModalEl.className = 'gmaps-modal-backdrop';
    this.googleModalEl.style.display = 'none';

    this.tourBannerEl = document.createElement('div');
    this.tourBannerEl.className = 'tour-banner glass-panel';
    this.tourBannerEl.style.display = 'none';

    this.flipBannerEl = document.createElement('div');
    this.flipBannerEl.className = 'flip-status-banner';
    this.flipBannerEl.style.display = 'none';

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.toastEl.style.display = 'none';

    this.uiRoot.append(
      this.topBarEl,
      this.leftPanelEl,
      this.rightPanelEl,
      this.gimbalEl,
      this.mobileQuickHudEl,
      this.mobileBottomNavEl,
      this.popoverEl,
      this.googleModalEl,
      this.tourBannerEl,
      this.flipBannerEl,
      this.toastEl
    );
  }

  private createSheetHeaderActions(): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-header-actions';

    const expBtn = document.createElement('button');
    expBtn.className = 'sheet-action-btn';
    expBtn.dataset.role = 'sheet-expand';
    expBtn.title = 'Mở rộng hoặc thu nhỏ';
    expBtn.textContent = '⤢ Mở';
    expBtn.onclick = (e) => {
      e.stopPropagation();
      this.mobileSheetMode = this.mobileSheetMode === 'full' ? 'half' : 'full';
      this.syncResponsiveClasses();
      this.handlers.onMobileSheetModeChange(this.mobileSheetMode);
    };

    const closeBtn = document.createElement('button');
    closeBtn.className = 'sheet-action-btn close-sheet-btn';
    closeBtn.setAttribute('aria-label', 'Đóng bảng');
    closeBtn.textContent = '✕ Đóng';
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      this.mobileTab = 'map';
      this.mobileSheetMode = 'peek';
      this.syncResponsiveClasses();
      this.handlers.onMobileSheetModeChange('peek');
    };

    wrap.append(expBtn, closeBtn);
    return wrap;
  }

  private createSheetHandle(label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = 'sheet-handle-btn';
    btn.setAttribute('aria-label', `Kéo xuống hoặc nhấn để đóng ${label}`);
    btn.innerHTML = `<span class="sheet-pill"></span><span class="sheet-hint">Kéo xuống hoặc nhấn ✕ Đóng</span>`;
    btn.onclick = () => {
      // Single tap collapses down cleanly on mobile: full -> half -> closed
      if (this.mobileSheetMode === 'full') this.mobileSheetMode = 'half';
      else {
        this.mobileTab = 'map';
        this.mobileSheetMode = 'peek';
      }
      this.syncResponsiveClasses();
      this.handlers.onMobileSheetModeChange(this.mobileSheetMode);
    };
    return btn;
  }

  private attachSheetSwipe(el: HTMLElement): void {
    let startY: number | null = null;
    el.addEventListener('pointerdown', (e) => {
      startY = e.clientY;
    });
    el.addEventListener('pointerup', (e) => {
      if (startY === null) return;
      const dy = e.clientY - startY;
      startY = null;
      if (dy > 38) {
        if (this.mobileSheetMode === 'full') this.mobileSheetMode = 'half';
        else {
          this.mobileTab = 'map';
          this.mobileSheetMode = 'peek';
        }
        this.syncResponsiveClasses();
        this.handlers.onMobileSheetModeChange(this.mobileSheetMode);
      } else if (dy < -38) {
        this.mobileSheetMode = 'full';
        this.syncResponsiveClasses();
        this.handlers.onMobileSheetModeChange('full');
      }
    });
    el.addEventListener('pointercancel', () => {
      startY = null;
    });
  }

  public collapseMobileSheetQuietly(): boolean {
    if (window.innerWidth < 1024 && this.mobileSheetMode === 'half') {
      this.mobileTab = 'map';
      this.mobileSheetMode = 'peek';
      this.syncResponsiveClasses();
      return true;
    }
    return false;
  }

  public setMobileTab(tab: MobileTab): void {
    if (tab === 'map') {
      this.mobileTab = 'map';
      this.mobileSheetMode = 'peek';
    } else if (this.mobileTab === tab && this.mobileSheetMode !== 'peek') {
      // Clicking the already-open tab closes the bottom sheet so users can toggle cleanly!
      this.mobileTab = 'map';
      this.mobileSheetMode = 'peek';
    } else {
      this.mobileTab = tab;
      this.mobileSheetMode = 'half';
    }
    this.syncResponsiveClasses();
    this.handlers.onMobileSheetModeChange(this.mobileSheetMode);
  }

  private syncResponsiveClasses(): void {
    const isMobile = window.innerWidth < 1024;
    this.uiRoot.classList.toggle('is-mobile', isMobile);
    this.uiRoot.dataset.mobileTab = this.mobileTab;
    this.uiRoot.dataset.sheetMode = this.mobileSheetMode;

    this.mobileBottomNavEl.querySelectorAll('.mobile-nav-btn').forEach((el) => {
      const btn = el as HTMLButtonElement;
      btn.classList.toggle('active', btn.dataset.tab === this.mobileTab);
    });

    this.uiRoot.querySelectorAll('[data-role="sheet-expand"]').forEach((el) => {
      (el as HTMLButtonElement).textContent = this.mobileSheetMode === 'full' ? '⤡ Thu nhỏ' : '⤢ Mở rộng';
    });
  }

  private buildGimbalStatic(): void {
    const dial = document.createElement('button');
    dial.className = 'compass-dial';
    dial.title = 'Đưa hướng Bắc lên trên';
    dial.innerHTML = `<span class="compass-n">B</span>`;
    this.compassNeedleEl = document.createElement('div');
    this.compassNeedleEl.className = 'compass-needle';
    dial.appendChild(this.compassNeedleEl);
    dial.onclick = () => this.handlers.onSnapCardinal('N');

    const interactBtn = document.createElement('button');
    interactBtn.className = 'gimbal-btn gimbal-mode-btn active';
    interactBtn.dataset.role = 'interact-mode';
    interactBtn.title = 'Chuyển thao tác kéo 1 ngón / chuột trái: Lia bản đồ ↔ Xoay 3D (Phím M)';
    interactBtn.textContent = '✋ Lia';
    interactBtn.onclick = () => this.handlers.onToggleInteractionMode();

    const zoomIn = document.createElement('button');
    zoomIn.className = 'gimbal-btn';
    zoomIn.title = 'Phóng to sa bàn';
    zoomIn.textContent = '＋';
    zoomIn.onclick = () => this.handlers.onZoomBy(0.76);

    const zoomOut = document.createElement('button');
    zoomOut.className = 'gimbal-btn';
    zoomOut.title = 'Thu nhỏ sa bàn';
    zoomOut.textContent = '－';
    zoomOut.onclick = () => this.handlers.onZoomBy(1.28);

    const rotLeft = document.createElement('button');
    rotLeft.className = 'gimbal-btn';
    rotLeft.textContent = '↺ -90°';
    rotLeft.onclick = () => this.handlers.onRotateBy(-Math.PI / 2);

    const rotRight = document.createElement('button');
    rotRight.className = 'gimbal-btn';
    rotRight.textContent = '↻ +90°';
    rotRight.onclick = () => this.handlers.onRotateBy(Math.PI / 2);

    const sep1 = document.createElement('div');
    sep1.className = 'gimbal-sep';

    const tiltBtn = document.createElement('button');
    tiltBtn.className = 'gimbal-btn';
    tiltBtn.dataset.role = 'tilt';
    tiltBtn.innerHTML = `📐 <span>2D / 3D</span>`;
    this.pitchReadoutEl = document.createElement('span');
    this.pitchReadoutEl.style.fontSize = '10px';
    this.pitchReadoutEl.style.opacity = '0.8';
    this.pitchReadoutEl.textContent = '35°';
    tiltBtn.appendChild(this.pitchReadoutEl);
    tiltBtn.onclick = () => this.handlers.onToggleTilt2D3D();

    const flipBtn = document.createElement('button');
    flipBtn.className = 'gimbal-btn flip-highlight';
    flipBtn.dataset.role = 'flip';
    flipBtn.textContent = '🔄 Lật 180°';
    flipBtn.onclick = () => this.handlers.onToggleFlip180();

    const sep2 = document.createElement('div');
    sep2.className = 'gimbal-sep';

    const autoBtn = document.createElement('button');
    autoBtn.className = 'gimbal-btn';
    autoBtn.dataset.role = 'auto';
    autoBtn.textContent = '🧭 Tự xoay';
    autoBtn.onclick = () => this.handlers.onToggleAutoRotate();

    const resetBtn = document.createElement('button');
    resetBtn.className = 'gimbal-btn';
    resetBtn.textContent = '⌂ Toàn cảnh';
    resetBtn.onclick = () => this.handlers.onResetView();

    this.gimbalEl.append(
      dial,
      interactBtn,
      zoomIn,
      zoomOut,
      rotLeft,
      rotRight,
      sep1,
      tiltBtn,
      flipBtn,
      sep2,
      autoBtn,
      resetBtn
    );
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.style.display = 'block';
    if (this.toastTimeout) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.style.display = 'none';
    }, 2400);
  }

  public render(state: AppUIState): void {
    this.latestState = state;
    this.renderTopBar();
    this.renderCatalogList();
    this.renderRoadmapPanel();
    this.renderPopover();
    this.renderGoogleModal();
    this.renderBanners();
    this.updateTelemetry(state.telemetry);
  }

  private renderTopBar(): void {
    const s = this.latestState;
    this.topBarEl.innerHTML = '';

    const rowTop = document.createElement('div');
    rowTop.className = 'top-row-main';

    const brand = document.createElement('div');
    brand.className = 'brand-card glass-panel';
    brand.innerHTML = `
      <div class="brand-logo">🏨</div>
      <div>
        <div class="brand-title">ĐÀ LẠT 3D</div>
        <div class="brand-sub">56 Khe Sanh</div>
      </div>
    `;

    const tools = document.createElement('div');
    tools.className = 'top-right-tools glass-panel';
    const todOptions: Array<{ id: TimeOfDay; label: string; title: string }> = [
      { id: 'dawn', label: '🌅', title: 'Sương sớm' },
      { id: 'day', label: '☀️', title: 'Ban ngày' },
      { id: 'sunset', label: '🌇', title: 'Hoàng hôn' },
      { id: 'night', label: '🌙', title: 'Ban đêm' },
    ];
    todOptions.forEach((opt) => {
      const b = document.createElement('button');
      b.className = `tod-btn ${s.timeOfDay === opt.id ? 'active' : ''}`;
      b.title = opt.title;
      b.textContent = opt.label;
      b.onclick = () => this.handlers.onChangeTimeOfDay(opt.id);
      tools.appendChild(b);
    });

    const lblBtn = document.createElement('button');
    lblBtn.className = `icon-chip ${s.showLabels ? 'active' : ''}`;
    lblBtn.title = 'Ẩn/hiện nhãn địa danh';
    lblBtn.textContent = s.showLabels ? '🏷' : '⊘';
    lblBtn.onclick = () => this.handlers.onToggleLabels();
    tools.appendChild(lblBtn);

    rowTop.append(brand, tools);

    const presets = document.createElement('div');
    presets.className = 'preset-strip glass-panel';

    const g3Label = document.createElement('span');
    g3Label.className = 'strip-tag';
    g3Label.textContent = '3N2Đ:';
    presets.appendChild(g3Label);

    PRESET_ROADMAPS.filter((p) => p.group === '3n2d').forEach((p) => {
      const btn = document.createElement('button');
      btn.className = `preset-btn day-btn ${s.activePresetId === p.id ? 'active' : ''}`;
      btn.title = `${p.title} — ${p.subtitle}`;
      btn.textContent = p.badge;
      btn.onclick = () => this.handlers.onApplyPreset(p.id);
      presets.appendChild(btn);
    });

    const sep = document.createElement('div');
    sep.className = 'strip-sep';
    presets.appendChild(sep);

    const gdLabel = document.createElement('span');
    gdLabel.className = 'strip-tag';
    gdLabel.textContent = 'Hướng:';
    presets.appendChild(gdLabel);

    PRESET_ROADMAPS.filter((p) => p.group === 'direction').forEach((p) => {
      const btn = document.createElement('button');
      btn.className = `preset-btn ${s.activePresetId === p.id ? 'active' : ''}`;
      btn.title = `${p.title} — ${p.subtitle}`;
      btn.textContent = p.badge;
      btn.onclick = () => this.handlers.onApplyPreset(p.id);
      presets.appendChild(btn);
    });

    this.topBarEl.append(rowTop, presets);
  }

  private renderCatalogList(): void {
    const s = this.latestState;
    if (!s) return;

    const orderMap = new Map<string, number>();
    let n = 0;
    s.stops.forEach((stop) => {
      if (stop.isHotelOrigin) orderMap.set(stop.id, 0);
      else orderMap.set(stop.id, ++n);
    });

    const filtered = DALAT_LANDMARKS.filter((lm) => {
      if (lm.isHotelOrigin) return true;
      if (this.categoryFilter !== 'all' && lm.category !== this.categoryFilter) return false;
      if (!this.searchQuery) return true;
      return (
        lm.name.toLowerCase().includes(this.searchQuery) ||
        lm.shortName.toLowerCase().includes(this.searchQuery) ||
        lm.address.toLowerCase().includes(this.searchQuery)
      );
    });

    this.catalogListEl.innerHTML = '';
    if (filtered.length === 0) {
      this.catalogListEl.innerHTML = `<div class="empty-state">Không tìm thấy địa điểm nào.</div>`;
      return;
    }

    filtered.forEach((lm) => {
      const order = orderMap.get(lm.id);
      const cat = CATEGORY_META[lm.category];
      const dir = DIRECTION_META[lm.direction];
      const card = document.createElement('div');
      card.className = `lm-card ${lm.isHotelOrigin ? 'hotel-card' : order ? 'in-route' : ''}`;

      const top = document.createElement('div');
      top.className = 'lm-card-top';
      top.innerHTML = `
        <div class="lm-name">${cat.icon} ${lm.shortName}</div>
        <span class="elev-pill" style="${lm.isHotelOrigin ? 'background:rgba(16,185,129,0.22);color:#6ee7b7;' : ''}">${lm.isHotelOrigin ? 'Gốc' : dir.label.replace('Hướng ', '')}</span>
      `;

      const addr = document.createElement('div');
      addr.className = 'lm-addr';
      addr.textContent = lm.address;

      const meta = document.createElement('div');
      meta.className = 'lm-meta';
      meta.innerHTML = `
        <span style="color:${cat.color};font-weight:700;">${cat.shortLabel}</span>
        ${lm.isHotelOrigin ? '<span>Điểm xuất phát</span>' : `<span>⏱ ${lm.durationMin}p</span><span>${formatCurrencyVnd(lm.estimatedCostVnd)}</span>`}
      `;

      const actions = document.createElement('div');
      actions.className = 'lm-actions';

      if (lm.isHotelOrigin) {
        const homeBtn = document.createElement('button');
        homeBtn.className = 'btn-sm primary';
        homeBtn.textContent = '🎯 Xem KS trên bản đồ';
        homeBtn.onclick = () => {
          this.handlers.onSelectLandmark(lm.id);
          this.handlers.onFocusLandmark(lm.id);
          if (window.innerWidth < 1024) this.setMobileTab('map');
        };
        actions.appendChild(homeBtn);
      } else {
        const toggleBtn = document.createElement('button');
        toggleBtn.className = `btn-sm ${order ? 'added' : 'primary'}`;
        toggleBtn.textContent = order ? `✓ #${order} (Bỏ)` : '+ Thêm';
        toggleBtn.onclick = () => this.handlers.onToggleStop(lm.id);

        const focusBtn = document.createElement('button');
        focusBtn.className = 'btn-sm icon-only';
        focusBtn.title = 'Xem trên 3D';
        focusBtn.textContent = '🎯';
        focusBtn.onclick = () => {
          this.handlers.onSelectLandmark(lm.id);
          this.handlers.onFocusLandmark(lm.id);
          if (window.innerWidth < 1024) this.setMobileTab('map');
        };

        const mapLink = document.createElement('a');
        mapLink.className = 'btn-sm icon-only map-link-btn';
        mapLink.href = buildGoogleMapsUrl(lm);
        mapLink.target = '_blank';
        mapLink.rel = 'noopener';
        mapLink.title = 'Mở Google Maps chỉ đường xe máy';
        mapLink.textContent = '🗺';

        actions.append(toggleBtn, focusBtn, mapLink);
      }

      card.append(top, addr, meta, actions);
      this.catalogListEl.appendChild(card);
    });
  }

  private renderRoadmapPanel(): void {
    const s = this.latestState;
    const sum = s.summary;
    const visitCount = Math.max(0, sum.stops.length - 1);

    this.kpiContainerEl.innerHTML = `
      <div class="kpi-box">
        <div class="kpi-value">${visitCount}</div>
        <div class="kpi-label">Điểm ghé</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-value">${sum.totalDistanceKm.toFixed(1)} km</div>
        <div class="kpi-label">Khứ hồi</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-value">${formatDurationVietnamese(sum.totalDurationMinutes)}</div>
        <div class="kpi-label">Tổng giờ</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-value">${formatCurrencyVnd(sum.estimatedCostVnd).replace('đ', '')}</div>
        <div class="kpi-label">Chi phí</div>
      </div>
    `;

    this.toolbarContainerEl.innerHTML = '';
    const row1 = document.createElement('div');
    row1.className = 'toolbar-row';

    const motoBtn = document.createElement('button');
    motoBtn.className = `seg-btn ${s.mode === 'motorbike' ? 'active' : ''}`;
    motoBtn.textContent = '🛵 Xe máy';
    motoBtn.onclick = () => this.handlers.onChangeMode('motorbike');

    const carBtn = document.createElement('button');
    carBtn.className = `seg-btn ${s.mode === 'car' ? 'active' : ''}`;
    carBtn.textContent = '🚗 Ô tô';
    carBtn.onclick = () => this.handlers.onChangeMode('car');

    const timeSel = document.createElement('select');
    timeSel.className = 'time-select';
    [330, 390, 420, 450, 480, 510, 540].forEach((min) => {
      const opt = document.createElement('option');
      opt.value = String(min);
      opt.textContent = `Từ ${formatMinutesToClock(min)}`;
      if (min === s.startMinutes) opt.selected = true;
      timeSel.appendChild(opt);
    });
    timeSel.onchange = () => this.handlers.onChangeStartTime(Number(timeSel.value));
    row1.append(motoBtn, carBtn, timeSel);

    const row2 = document.createElement('div');
    row2.className = 'toolbar-row';

    const optBtn = document.createElement('button');
    optBtn.className = 'action-btn optimize';
    optBtn.textContent = '✨ Tối ưu';
    optBtn.disabled = visitCount < 2;
    optBtn.onclick = () => this.handlers.onOptimize();

    const tourBtn = document.createElement('button');
    tourBtn.className = 'action-btn tour';
    tourBtn.textContent = s.tourActive ? '⏸ Đang bay' : '▶ Bay 3D';
    tourBtn.disabled = visitCount < 1;
    tourBtn.onclick = () => {
      if (s.tourActive) this.handlers.onTogglePauseTour();
      else {
        if (window.innerWidth < 1024) this.setMobileTab('map');
        this.handlers.onStartTour();
      }
    };

    const gmapsFull = document.createElement('a');
    gmapsFull.className = 'action-btn gmaps-launch';
    gmapsFull.href = buildMultiStopGoogleMapsUrl(s.stops, s.mode);
    gmapsFull.target = '_blank';
    gmapsFull.rel = 'noopener';
    gmapsFull.title = 'Mở toàn bộ lộ trình trong Google Maps để kiểm tra & dẫn đường';
    gmapsFull.textContent = '🗺 Google Maps';

    row2.append(optBtn, tourBtn, gmapsFull);

    // Compact Live Routing Status Pill (shows ORS quota usage + opens modal)
    const statusRow = document.createElement('div');
    statusRow.className = 'routing-status-row';
    const rs = s.routingStatus;
    const limitLabel = rs.orsDailyLimit.toLocaleString('vi-VN');
    const sourceBadge = rs.economyPauseOrs && rs.hasOrsKey
      ? `🔒 ORS khóa (${rs.orsCachedCount} lưu · ${rs.orsCallsToday}/${limitLabel})`
      : rs.activeSource === 'ors'
        ? `🟢 ORS · ${rs.orsCallsToday}/${limitLabel} (${rs.orsCachedCount} lưu)`
        : rs.activeSource === 'osrm'
          ? `🔵 OSRM dự phòng${rs.hasOrsKey ? ` · ${rs.orsCallsToday}/${limitLabel}` : ''}`
          : '🟡 Đồ thị Đà Lạt (Né hồ)';
    statusRow.innerHTML = `<span class="rs-label">${sourceBadge}</span>`;
    const keyBtn = document.createElement('button');
    keyBtn.className = 'rs-key-btn';
    keyBtn.textContent = rs.hasOrsKey ? '🔑 Quản lý ORS' : '🔑 Kết nối ORS';
    keyBtn.onclick = () => {
      this.googleModalOpen = true;
      this.renderGoogleModal();
    };
    statusRow.appendChild(keyBtn);

    this.toolbarContainerEl.append(row1, row2, statusRow);

    this.roadmapBodyEl.innerHTML = '';
    const activePreset = PRESET_ROADMAPS.find((p) => p.id === s.activePresetId);
    if (activePreset) {
      const banner = document.createElement('div');
      banner.className = 'active-preset-chip';
      banner.innerHTML = `<strong>${activePreset.title}</strong> · ${activePreset.subtitle}`;
      this.roadmapBodyEl.appendChild(banner);
    }

    let lastPeriod: DayPeriod | null = null;
    sum.schedule.forEach((item, idx) => {
      if (item.period === 'origin') {
        const homeRow = document.createElement('div');
        homeRow.className = 'stop-item hotel-origin-row';
        homeRow.onclick = () => {
          this.handlers.onSelectLandmark(HOME_HOTEL_ID);
          this.handlers.onFocusLandmark(HOME_HOTEL_ID);
        };
        homeRow.innerHTML = `
          <div class="stop-num hotel-num">🏨</div>
          <div class="stop-body">
            <div class="stop-name">Xuất phát: Greenview Hotel</div>
            <div class="stop-time" style="color:#6ee7b7;">${item.arrivalLabel} · ${item.landmark.address}</div>
          </div>
        `;
        this.roadmapBodyEl.appendChild(homeRow);
        lastPeriod = 'origin';
        return;
      }

      if (item.period !== lastPeriod) {
        lastPeriod = item.period;
        const pMeta = PERIOD_META[item.period];
        const divider = document.createElement('div');
        divider.className = 'period-divider';
        divider.style.borderColor = pMeta.color;
        divider.innerHTML = `
          <span style="color:${pMeta.color};">${pMeta.icon} ${pMeta.label.toUpperCase()}</span>
          <span class="period-hint">${pMeta.timeHint}</span>
        `;
        this.roadmapBodyEl.appendChild(divider);
      }

      if (item.legFromPrev) {
        const leg = document.createElement('div');
        leg.className = 'leg-connector';
        leg.textContent = `↳ ${item.legFromPrev.distanceKm.toFixed(1)} km đường bộ · ~${item.legFromPrev.travelMinutes}p`;
        this.roadmapBodyEl.appendChild(leg);
      }

      const cat = CATEGORY_META[item.landmark.category];
      const row = document.createElement('div');
      row.className = 'stop-item';
      row.draggable = true;
      row.addEventListener('dragstart', () => {
        this.dragIndex = idx;
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => {
        this.dragIndex = null;
        row.classList.remove('dragging');
      });
      row.addEventListener('dragover', (e) => e.preventDefault());
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        if (this.dragIndex !== null && this.dragIndex !== idx && idx >= 1 && this.dragIndex >= 1) {
          this.handlers.onMoveStop(this.dragIndex, idx);
        }
      });

      const num = document.createElement('div');
      num.className = 'stop-num';
      num.textContent = String(item.index);

      const body = document.createElement('div');
      body.className = 'stop-body';
      body.onclick = () => {
        this.handlers.onSelectLandmark(item.landmark.id);
        this.handlers.onFocusLandmark(item.landmark.id);
      };
      body.innerHTML = `
        <div class="stop-name">${cat.icon} ${item.landmark.shortName}</div>
        <div class="stop-time">${item.arrivalLabel} – ${item.departureLabel} · ${item.landmark.address}</div>
        <div class="stop-note">${item.activityNote}</div>
      `;

      const ctrls = document.createElement('div');
      ctrls.className = 'stop-controls';

      const navA = document.createElement('a');
      navA.className = 'mini-icon-btn map-nav-a';
      navA.href = buildGoogleMapsUrl(item.landmark);
      navA.target = '_blank';
      navA.rel = 'noopener';
      navA.title = 'Chỉ đường xe máy trên Google Maps';
      navA.textContent = '🗺';
      navA.onclick = (e) => e.stopPropagation();

      const up = document.createElement('button');
      up.className = 'mini-icon-btn';
      up.textContent = '↑';
      up.disabled = idx <= 1;
      up.onclick = (e) => {
        e.stopPropagation();
        this.handlers.onMoveStop(idx, idx - 1);
      };

      const down = document.createElement('button');
      down.className = 'mini-icon-btn';
      down.textContent = '↓';
      down.disabled = idx === sum.schedule.length - 1;
      down.onclick = (e) => {
        e.stopPropagation();
        this.handlers.onMoveStop(idx, idx + 1);
      };

      const del = document.createElement('button');
      del.className = 'mini-icon-btn danger';
      del.textContent = '×';
      del.onclick = (e) => {
        e.stopPropagation();
        this.handlers.onRemoveStop(item.landmark.id);
      };

      ctrls.append(navA, up, down, del);
      row.append(num, body, ctrls);
      this.roadmapBodyEl.appendChild(row);
    });

    if (visitCount === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-state';
      hint.innerHTML =
        'Chọn <strong>Ngày 1/2/3</strong> hoặc hướng <strong>Đông/Tây/Nam/Bắc</strong> ở trên, hoặc chọn từ tab <strong>15 Điểm</strong>.';
      this.roadmapBodyEl.appendChild(hint);
    } else if (sum.returnToHotelLeg) {
      const ret = document.createElement('div');
      ret.className = 'return-home-card';
      ret.innerHTML = `↩ Về nghỉ tại <strong>Greenview Hotel (56 Khe Sanh)</strong>: ${sum.returnToHotelLeg.distanceKm.toFixed(1)} km (~${sum.returnToHotelLeg.travelMinutes}p)`;
      ret.onclick = () => this.handlers.onFocusLandmark(HOME_HOTEL_ID);
      this.roadmapBodyEl.appendChild(ret);
    }

    this.renderElevationChart();
  }

  private renderGoogleModal(): void {
    if (!this.googleModalOpen) {
      this.googleModalEl.style.display = 'none';
      return;
    }
    const rs = this.latestState.routingStatus;
    const limitLabel = rs.orsDailyLimit.toLocaleString('vi-VN');
    const sourceText =
      rs.activeSource === 'ors'
        ? 'OpenRouteService (ORS)'
        : rs.activeSource === 'osrm'
          ? 'Đường phố thực (OSRM dự phòng)'
          : 'Đồ thị đường bộ Đà Lạt (né toàn bộ mặt hồ)';
    this.googleModalEl.style.display = 'flex';
    this.googleModalEl.innerHTML = `
      <div class="gmaps-modal glass-panel">
        <div class="popover-head">
          <div>
            <div class="popover-title">🧭 Quản lý OpenRouteService (ORS)</div>
            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Nguồn hiện tại: <strong>${sourceText}</strong></div>
          </div>
          <button class="collapse-btn" data-role="close-gm">×</button>
        </div>
        ${
          rs.maskedKey
            ? `<div class="ors-key-badge">✅ Đã kết nối key: <code>${rs.maskedKey}</code></div>`
            : ''
        }
        <div class="ors-quota-box">
          <div>Hôm nay đã gọi: <strong>${rs.orsCallsToday} / ${limitLabel}</strong> lượt</div>
          <div>Đã lưu vĩnh viễn: <strong>${rs.orsCachedCount}</strong> chặng ORS (${rs.cachedLegCount} tổng chặng trên máy)</div>
          <div class="ors-quota-tip">Tối ưu tiết kiệm: gom cả tuyến thành <strong>1 request POST</strong>, dùng chung cache Xe máy/Ô tô, tự lưu vào <code>localStorage</code>.</div>
        </div>
        ${rs.lastError ? `<div class="gm-err">⚠ ${rs.lastError}</div>` : ''}
        <button class="action-btn ${rs.economyPauseOrs ? 'economy-open' : 'economy-locked'}" data-role="toggle-econ">
          ${
            rs.economyPauseOrs
              ? '⚡ Mở lại tự tải ORS (đang khóa 0 lượt gọi mới)'
              : '🔒 Khóa tiết kiệm (Ngưng gọi ORS mới)'
          }
        </button>
        <input type="text" class="search-input" data-role="gm-key" placeholder="Dán ORS API Key mới nếu muốn đổi..." />
        <div class="popover-actions">
          <button class="action-btn optimize" data-role="save-gm">Lưu &amp; Tải tuyến ORS</button>
          <button class="footer-btn" data-role="refresh-gm">↻ Tải chặng thiếu</button>
          ${rs.hasOrsKey ? `<button class="footer-btn clear" data-role="clear-gm">Xóa key</button>` : ''}
        </div>
        <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">
          Miễn phí 2.000 lượt/ngày tại <em>account.heigit.org (OpenRouteService)</em>. Nút <strong>↻ Tải chặng thiếu</strong> giữ nguyên các chặng ORS đã lưu.
        </div>
      </div>
    `;
    const close = () => {
      this.googleModalOpen = false;
      this.renderGoogleModal();
    };
    this.googleModalEl.onclick = (e) => {
      if (e.target === this.googleModalEl) close();
    };
    (this.googleModalEl.querySelector('[data-role="close-gm"]') as HTMLButtonElement).onclick = close;
    (this.googleModalEl.querySelector('[data-role="toggle-econ"]') as HTMLButtonElement).onclick = () => {
      this.handlers.onToggleOrsEconomy(!rs.economyPauseOrs);
      close();
    };
    (this.googleModalEl.querySelector('[data-role="save-gm"]') as HTMLButtonElement).onclick = () => {
      const val = (this.googleModalEl.querySelector('[data-role="gm-key"]') as HTMLInputElement).value.trim();
      if (!val) {
        this.showToast('Vui lòng dán OpenRouteService API Key');
        return;
      }
      this.handlers.onSaveOrsApiKey(val);
      close();
    };
    (this.googleModalEl.querySelector('[data-role="refresh-gm"]') as HTMLButtonElement).onclick = () => {
      this.handlers.onRefreshLiveRoutes();
      close();
    };
    const clr = this.googleModalEl.querySelector('[data-role="clear-gm"]') as HTMLButtonElement | null;
    if (clr) {
      clr.onclick = () => {
        this.handlers.onClearOrsApiKey();
        close();
      };
    }
  }

  private renderElevationChart(): void {
    const sum = this.latestState.summary;
    this.elevationContainerEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'elevation-head';
    head.innerHTML = `
      <span>Mặt cắt đồi dốc (m)</span>
      <span class="elevation-sub">+${sum.totalElevationGainM}m dốc</span>
    `;
    this.elevationContainerEl.appendChild(head);

    const profile = sum.elevationProfile;
    if (profile.length < 2) return;

    const W = 280;
    const H = 62;
    const padL = 6;
    const padR = 6;
    const padT = 10;
    const padB = 12;
    const minE = 1365;
    const maxE = 1615;

    const toX = (p: number) => padL + p * (W - padL - padR);
    const toY = (e: number) => padT + (1 - Math.max(0, Math.min(1, (e - minE) / (maxE - minE)))) * (H - padT - padB);

    const linePts = profile.map((pt) => `${toX(pt.progress).toFixed(1)},${toY(pt.elevationM).toFixed(1)}`).join(' ');
    const areaPts = `${toX(0)},${H - padB} ${linePts} ${toX(1)},${H - padB}`;

    const stopNodes = profile
      .filter((pt) => pt.stopIndex !== undefined)
      .map(
        (pt) => `
          <circle cx="${toX(pt.progress).toFixed(1)}" cy="${toY(pt.elevationM).toFixed(1)}" r="3.2" fill="${pt.stopIndex === 0 ? '#10b981' : '#fbbf24'}" stroke="#0f172a" stroke-width="1.2" />
        `
      )
      .join('');

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.classList.add('elevation-svg');
    svg.innerHTML = `
      <defs>
        <linearGradient id="elevFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.45" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.06" />
        </linearGradient>
      </defs>
      <polygon points="${areaPts}" fill="url(#elevFill)" />
      <polyline points="${linePts}" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round" />
      ${stopNodes}
      <text x="${padL}" y="${H - 2}" fill="#6ee7b7" font-size="8">★ KS 56 Khe Sanh</text>
      <text x="${W - padR}" y="${H - 2}" fill="#94a3b8" font-size="8" text-anchor="end">~${sum.totalDistanceKm.toFixed(1)} km</text>
      <circle class="hover-dot" cx="-10" cy="-10" r="4" fill="#38bdf8" stroke="#fff" stroke-width="1.4" opacity="0" />
    `;

    const hoverDot = svg.querySelector('.hover-dot') as SVGCircleElement;
    svg.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      let nearest = profile[0];
      let minDiff = Infinity;
      for (const pt of profile) {
        const d = Math.abs(pt.progress - relX);
        if (d < minDiff) {
          minDiff = d;
          nearest = pt;
        }
      }
      hoverDot.setAttribute('cx', toX(nearest.progress).toFixed(1));
      hoverDot.setAttribute('cy', toY(nearest.elevationM).toFixed(1));
      hoverDot.setAttribute('opacity', '1');
      this.handlers.onChartHover({ x: nearest.worldX, y: nearest.worldY, z: nearest.worldZ });
    });
    svg.addEventListener('mouseleave', () => {
      hoverDot.setAttribute('opacity', '0');
      this.handlers.onChartHover(null);
    });

    this.elevationContainerEl.appendChild(svg);
  }

  private renderPopover(): void {
    const s = this.latestState;
    if (!s.selectedLandmarkId || s.telemetry.isFlipped180 || s.tourActive) {
      this.popoverEl.style.display = 'none';
      return;
    }
    const lm = LANDMARK_MAP[s.selectedLandmarkId];
    if (!lm) {
      this.popoverEl.style.display = 'none';
      return;
    }
    const stopIdx = s.stops.findIndex((st) => st.id === lm.id);
    const inRoute = stopIdx !== -1;
    const cat = CATEGORY_META[lm.category];
    const act = ACTIVITY_META[lm.activityKind];

    this.popoverEl.style.display = 'block';
    this.popoverEl.innerHTML = `
      <div class="popover-head">
        <div>
          <div style="font-size:10px;font-weight:700;color:${cat.color};margin-bottom:2px;">${cat.icon} ${cat.label.toUpperCase()} · ${act.icon} ${act.label} · ${lm.elevationM.toLocaleString('vi-VN')}m</div>
          <div class="popover-title">${lm.name}</div>
          <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">📍 ${lm.address}</div>
        </div>
        <button class="collapse-btn" data-role="close-pop">×</button>
      </div>
      <div class="popover-desc">${lm.description}</div>
      <div class="tag-row">
        <span class="tag-pill">🕒 ${lm.bestTime}</span>
        <span class="tag-pill">🎫 ${lm.ticketInfo}</span>
      </div>
      <div class="popover-actions">
        ${
          lm.isHotelOrigin
            ? `<button class="action-btn optimize" data-role="focus-pop">🎯 Phóng tới KS</button>`
            : `<button class="action-btn ${inRoute ? 'optimize' : 'tour'}" data-role="toggle-pop">
                 ${inRoute ? `✓ Điểm #${stopIdx} (Bỏ)` : '+ Thêm lộ trình'}
               </button>`
        }
        <a class="footer-btn nav-cta" href="${buildGoogleMapsUrl(lm)}" target="_blank" rel="noopener">🗺 Google Maps</a>
      </div>
    `;
    (this.popoverEl.querySelector('[data-role="close-pop"]') as HTMLButtonElement).onclick = () =>
      this.handlers.onSelectLandmark(null);
    const togglePop = this.popoverEl.querySelector('[data-role="toggle-pop"]') as HTMLButtonElement | null;
    if (togglePop) togglePop.onclick = () => this.handlers.onToggleStop(lm.id);
    const focusPop = this.popoverEl.querySelector('[data-role="focus-pop"]') as HTMLButtonElement | null;
    if (focusPop) focusPop.onclick = () => this.handlers.onFocusLandmark(lm.id);
  }

  private renderBanners(): void {
    const s = this.latestState;

    if (s.telemetry.isFlipped180) {
      this.flipBannerEl.style.display = 'flex';
      this.flipBannerEl.innerHTML = `
        <span>🔄 Mặt sau: Bản đồ &amp; mặt cắt</span>
        <button class="icon-chip active" data-role="flip-back">Về 3D</button>
      `;
      (this.flipBannerEl.querySelector('[data-role="flip-back"]') as HTMLButtonElement).onclick = () =>
        this.handlers.onToggleFlip180();
    } else {
      this.flipBannerEl.style.display = 'none';
    }

    if (s.tourActive) {
      this.tourBannerEl.style.display = 'flex';
      const pct = Math.round(s.tourProgress * 100);
      this.tourBannerEl.innerHTML = `
        <span class="tour-banner-text">🛵 ${s.tourCurrentStopName ?? 'Greenview'} (${pct}%)</span>
        <button class="icon-chip" data-role="pause">${s.tourPaused ? '▶' : '⏸'}</button>
        <button class="icon-chip" data-role="speed">${s.tourSpeed}x</button>
        <button class="icon-chip" data-role="stop">■</button>
      `;
      (this.tourBannerEl.querySelector('[data-role="pause"]') as HTMLButtonElement).onclick = () =>
        this.handlers.onTogglePauseTour();
      (this.tourBannerEl.querySelector('[data-role="speed"]') as HTMLButtonElement).onclick = () => {
        const next = s.tourSpeed >= 2 ? 1 : s.tourSpeed + 0.5;
        this.handlers.onChangeTourSpeed(next);
      };
      (this.tourBannerEl.querySelector('[data-role="stop"]') as HTMLButtonElement).onclick = () =>
        this.handlers.onStopTour();
    } else {
      this.tourBannerEl.style.display = 'none';
    }
  }

  public updateTelemetry(t: CameraTelemetry): void {
    this.compassNeedleEl.style.transform = `rotate(${-t.azimuthDeg.toFixed(1)}deg)`;
    this.pitchReadoutEl.textContent = `${t.pitchDeg}°`;
    const tiltBtn = this.gimbalEl.querySelector('[data-role="tilt"]') as HTMLButtonElement;
    const flipBtn = this.gimbalEl.querySelector('[data-role="flip"]') as HTMLButtonElement;
    const autoBtn = this.gimbalEl.querySelector('[data-role="auto"]') as HTMLButtonElement;
    tiltBtn.classList.toggle('active', t.is2D);
    flipBtn.classList.toggle('active', t.isFlipped180);
    flipBtn.textContent = t.isFlipped180 ? '🗺 Về 3D' : '🔄 Lật 180°';
    autoBtn.classList.toggle('active', t.isAutoRotate);

    const interactBtn = this.gimbalEl.querySelector('[data-role="interact-mode"]') as HTMLButtonElement | null;
    if (interactBtn) {
      const isPan = t.interactionMode === 'pan';
      interactBtn.classList.toggle('active', isPan);
      interactBtn.textContent = isPan ? '✋ Lia' : '🔄 Xoay';
    }

    const mInteract = this.mobileQuickHudEl.querySelector('[data-role="m-interact"]') as HTMLButtonElement | null;
    if (mInteract) {
      const isPan = t.interactionMode === 'pan';
      mInteract.classList.toggle('active', isPan);
      mInteract.textContent = isPan ? '✋' : '🔄';
    }

    const mTilt = this.mobileQuickHudEl.querySelector('[data-role="m-tilt"]') as HTMLButtonElement | null;
    const mFlip = this.mobileQuickHudEl.querySelector('[data-role="m-flip"]') as HTMLButtonElement | null;
    if (mTilt) {
      mTilt.classList.toggle('active', t.is2D);
      mTilt.textContent = t.is2D ? '3D' : '2D';
    }
    if (mFlip) {
      mFlip.classList.toggle('active', t.isFlipped180);
      mFlip.textContent = t.isFlipped180 ? '🗺' : '🔄';
    }
  }

  public updateTourStatus(progress: number, stopName: string | null): void {
    if (!this.latestState?.tourActive) return;
    const pct = Math.round(progress * 100);
    const textEl = this.tourBannerEl.querySelector('.tour-banner-text');
    if (textEl) textEl.textContent = `🛵 ${stopName ?? 'Greenview'} (${pct}%)`;
  }

  public updateProjectedLabels(
    pins: ProjectedPinLabel[],
    legs: ProjectedLegLabel[],
    showLabels: boolean
  ): void {
    if (!showLabels) {
      this.labelsLayer.style.display = 'none';
      return;
    }
    this.labelsLayer.style.display = 'block';

    if (!this.leaderSvg) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'label-leaders-svg');
      svg.setAttribute('aria-hidden', 'true');
      this.labelsLayer.insertBefore(svg, this.labelsLayer.firstChild);
      this.leaderSvg = svg;
    }

    const isCompactScreen = window.innerWidth < 768;
    const layout = computeProjectedPinLayout(pins, isCompactScreen);
    const placedBoxes: LabelBox[] = [];
    const overlaps = (box: LabelBox) =>
      placedBoxes.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1);

    for (const item of layout) {
      const { pin: p, drawX, drawY, compact, hidden, needsLeader, labelHeight, box } = item;
      let el = this.pinElements.get(p.id);
      if (!el) {
        el = document.createElement('button');
        el.className = 'pin-label';
        el.onclick = (e) => {
          e.stopPropagation();
          if (p.isHotel) {
            this.handlers.onSelectLandmark(p.id);
            this.handlers.onFocusLandmark(p.id);
          } else {
            this.handlers.onToggleStop(p.id);
          }
        };
        this.labelsLayer.appendChild(el);
        this.pinElements.set(p.id, el);
      }

      let leader = this.pinLeaderElements.get(p.id);
      if (!leader) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', 'pin-leader-line');
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('class', 'pin-leader-dot');
        dot.setAttribute('r', '2.6');
        this.leaderSvg.appendChild(line);
        this.leaderSvg.appendChild(dot);
        leader = { line, dot };
        this.pinLeaderElements.set(p.id, leader);
      }

      if (!p.visible || hidden) {
        el.style.display = 'none';
        leader.line.style.display = 'none';
        leader.dot.style.display = 'none';
        continue;
      }

      if (box) placedBoxes.push(box);

      el.style.display = 'inline-flex';
      el.style.left = `${drawX.toFixed(1)}px`;
      el.style.top = `${drawY.toFixed(1)}px`;
      el.style.zIndex = String(
        p.isHotel ? 24 : p.isSelected ? 20 : p.stopIndex !== null ? (compact ? 14 : 18) : compact ? 4 : 8
      );
      el.classList.toggle('hotel-pin', p.isHotel);
      el.classList.toggle('in-route', !p.isHotel && p.stopIndex !== null);
      el.classList.toggle('selected', p.isSelected);
      el.classList.toggle('compact-dot', compact);
      el.title = `${p.shortName} · ${p.elevationM.toLocaleString('vi-VN')}m`;

      const catColor = CATEGORY_META[p.category].color;
      const badgeKey = `${p.isHotel ? (isCompactScreen ? 'hm' : 'h') : compact ? 'c' : 'f'}|${p.stopIndex ?? ''}|${p.shortName}`;
      if (el.dataset.key !== badgeKey) {
        el.dataset.key = badgeKey;
        if (p.isHotel) {
          el.innerHTML = isCompactScreen
            ? `<span class="hotel-pin-badge">🏨</span><span>Greenview</span>`
            : `<span class="hotel-pin-badge">🏨</span><span>Greenview · 56 Khe Sanh</span>`;
        } else if (compact) {
          el.innerHTML =
            p.stopIndex !== null
              ? `<span class="pin-order-badge">${p.stopIndex}</span>`
              : `<span class="pin-dot" style="background:${catColor}"></span>`;
        } else if (p.stopIndex !== null) {
          el.innerHTML = `<span class="pin-order-badge">${p.stopIndex}</span><span>${p.shortName}</span>`;
        } else {
          el.innerHTML = `<span class="pin-dot" style="background:${catColor}"></span><span>${p.shortName}</span>`;
        }
      }

      if (needsLeader) {
        const startY = drawY <= p.y ? drawY : drawY - labelHeight;
        const strokeColor = p.isHotel
          ? '#34d399'
          : p.isSelected
            ? '#38bdf8'
            : p.stopIndex !== null
              ? '#fde047'
              : '#e2e8f0';
        leader.line.setAttribute('x1', drawX.toFixed(1));
        leader.line.setAttribute('y1', startY.toFixed(1));
        leader.line.setAttribute('x2', p.x.toFixed(1));
        leader.line.setAttribute('y2', p.y.toFixed(1));
        leader.line.setAttribute('stroke', strokeColor);
        leader.line.style.display = 'inline';

        leader.dot.setAttribute('cx', p.x.toFixed(1));
        leader.dot.setAttribute('cy', p.y.toFixed(1));
        leader.dot.setAttribute('fill', strokeColor);
        leader.dot.style.display = 'inline';
      } else {
        leader.line.style.display = 'none';
        leader.dot.style.display = 'none';
      }
    }

    while (this.legElements.length < legs.length) {
      const div = document.createElement('div');
      div.className = 'leg-badge';
      this.labelsLayer.appendChild(div);
      this.legElements.push(div);
    }
    this.legElements.forEach((div, idx) => {
      const leg = legs[idx];
      if (!leg || !leg.visible || isCompactScreen) {
        div.style.display = 'none';
        return;
      }
      const box: LabelBox = { x1: leg.x - 36, y1: leg.y - 9, x2: leg.x + 36, y2: leg.y + 9 };
      if (overlaps(box)) {
        div.style.display = 'none';
        return;
      }
      placedBoxes.push(box);
      div.style.display = 'block';
      div.style.left = `${leg.x.toFixed(1)}px`;
      div.style.top = `${leg.y.toFixed(1)}px`;
      if (div.textContent !== leg.text) div.textContent = leg.text;
    });
  }
}

export interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ProjectedPinLayoutItem {
  pin: ProjectedPinLabel;
  drawX: number;
  drawY: number;
  compact: boolean;
  hidden: boolean;
  needsLeader: boolean;
  labelHeight: number;
  box: LabelBox | null;
}

const FULL_STAGGER_OFFSETS: ReadonlyArray<[number, number]> = [
  [0, 0],
  [0, -38],
  [0, 38],
  [0, -76],
  [0, 76],
  [0, -114],
  [68, -38],
  [-68, -38],
  [68, 38],
  [-68, 38],
  [0, 114],
];

const COMPACT_STAGGER_OFFSETS: ReadonlyArray<[number, number]> = [
  [0, 0],
  [0, -36],
  [0, 36],
  [36, 0],
  [-36, 0],
  [36, -36],
  [-36, -36],
  [36, 36],
  [-36, 36],
  [0, -72],
  [0, 72],
  [72, 0],
  [-72, 0],
];

export function computeProjectedPinLayout(
  pins: ProjectedPinLabel[],
  isCompactScreen: boolean
): ProjectedPinLayoutItem[] {
  const score = (p: ProjectedPinLabel) =>
    (p.isHotel ? 4000 : 0) +
    (p.isSelected ? 2000 : 0) +
    (p.stopIndex !== null ? 1000 - p.stopIndex : 0) -
    p.distanceToCamera * 0.1;

  const sortedPins = [...pins].sort((a, b) => score(b) - score(a));
  const placedBoxes: LabelBox[] = [];
  const padX = 6;
  const padY = 4;

  const overlaps = (box: LabelBox) =>
    placedBoxes.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1);

  const makeBox = (cx: number, cy: number, w: number, h: number): LabelBox => ({
    x1: cx - w / 2 - padX,
    y1: cy - h - padY,
    x2: cx + w / 2 + padX,
    y2: cy + padY,
  });

  const results: ProjectedPinLayoutItem[] = [];

  for (const p of sortedPins) {
    if (!p.visible) {
      results.push({
        pin: p,
        drawX: p.x,
        drawY: p.y,
        compact: false,
        hidden: true,
        needsLeader: false,
        labelHeight: 26,
        box: null,
      });
      continue;
    }

    const preferCompact = isCompactScreen && !p.isHotel && !p.isSelected;
    const fullW = p.isHotel
      ? (isCompactScreen ? 108 : 162)
      : Math.max(82, Math.ceil(p.shortName.length * 7.2) + (p.stopIndex !== null ? 36 : 24));
    const fullH = p.isHotel ? 28 : 26;
    const compactSize = p.stopIndex !== null ? 26 : 16;

    let drawX = p.x;
    let drawY = p.y;
    let compact = preferCompact;
    let labelHeight = preferCompact ? compactSize : fullH;
    let chosenBox: LabelBox | null = null;
    let placed = false;

    if (!preferCompact) {
      for (const [ox, oy] of FULL_STAGGER_OFFSETS) {
        const cx = p.x + ox;
        const cy = p.y + oy;
        const box = makeBox(cx, cy, fullW, fullH);
        if (!overlaps(box)) {
          drawX = cx;
          drawY = cy;
          chosenBox = box;
          placed = true;
          break;
        }
      }
    }

    if (!placed && !p.isHotel) {
      compact = true;
      labelHeight = compactSize;
      for (const [ox, oy] of COMPACT_STAGGER_OFFSETS) {
        const cx = p.x + ox;
        const cy = p.y + oy;
        const box = makeBox(cx, cy, compactSize, compactSize);
        if (!overlaps(box)) {
          drawX = cx;
          drawY = cy;
          chosenBox = box;
          placed = true;
          break;
        }
      }
    }

    if (!placed) {
      if (p.isHotel || p.isSelected || p.stopIndex !== null) {
        drawX = p.x;
        drawY = p.isHotel ? p.y : p.y - 30;
        const w = p.isHotel ? fullW : compact ? compactSize : fullW;
        labelHeight = p.isHotel ? fullH : compact ? compactSize : fullH;
        chosenBox = makeBox(drawX, drawY, w, labelHeight);
        placedBoxes.push(chosenBox);
      } else {
        // Crowded out-of-route unselected pin: temporarily hide instead of overlapping
        results.push({
          pin: p,
          drawX: p.x,
          drawY: p.y,
          compact: true,
          hidden: true,
          needsLeader: false,
          labelHeight: compactSize,
          box: null,
        });
        continue;
      }
    } else if (chosenBox) {
      placedBoxes.push(chosenBox);
    }

    const needsLeader = Math.hypot(drawX - p.x, drawY - p.y) > 6;
    results.push({
      pin: p,
      drawX,
      drawY,
      compact,
      hidden: false,
      needsLeader,
      labelHeight,
      box: chosenBox,
    });
  }

  return results;
}
