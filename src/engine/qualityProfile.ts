export interface QualityProfile {
  isMobile: boolean;
  terrainSegments: number;
  maxDpr: number;
  minDpr: number;
  shadowMapSize: number;
  castInstancedShadows: boolean;
  enableCas: boolean;
}

export function resolveQualityProfile(isMobile: boolean, devicePixelRatio = 1): QualityProfile {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (isMobile) {
    const maxDpr = Math.min(safeDpr, 1.5);
    return {
      isMobile: true,
      terrainSegments: 160,
      maxDpr,
      minDpr: Math.min(0.85, maxDpr),
      shadowMapSize: 1024,
      castInstancedShadows: false,
      enableCas: false,
    };
  }
  const maxDpr = Math.min(safeDpr, 2.0);
  return {
    isMobile: false,
    terrainSegments: 256,
    maxDpr,
    minDpr: Math.min(1.0, maxDpr),
    shadowMapSize: 2048,
    castInstancedShadows: true,
    enableCas: true,
  };
}

export interface AdaptiveFpsResult {
  changed: boolean;
  dpr: number;
  avgFps: number | null;
}

/**
 * Monitors rolling 1.5-second frame windows and smoothly nudges renderer DPR
 * down when sustained FPS < 35 and back up when sustained FPS > 52.
 */
export class AdaptiveFpsController {
  private readonly minDpr: number;
  private readonly maxDpr: number;
  private readonly windowSec = 1.5;
  private currentDpr: number;
  private accumSec = 0;
  private frameCount = 0;
  private lowWindows = 0;
  private highWindows = 0;

  constructor(minDpr: number, maxDpr: number, initialDpr = maxDpr) {
    this.minDpr = Math.max(0.5, minDpr);
    this.maxDpr = Math.max(this.minDpr, maxDpr);
    this.currentDpr = Math.max(this.minDpr, Math.min(this.maxDpr, initialDpr));
  }

  public getCurrentDpr(): number {
    return this.currentDpr;
  }

  public recordFrame(deltaSec: number): AdaptiveFpsResult {
    // Ignore non-positive deltas and tab-switch / stall spikes > 250ms
    if (!Number.isFinite(deltaSec) || deltaSec <= 0 || deltaSec > 0.25) {
      return { changed: false, dpr: this.currentDpr, avgFps: null };
    }

    this.accumSec += deltaSec;
    this.frameCount += 1;

    if (this.accumSec < this.windowSec) {
      return { changed: false, dpr: this.currentDpr, avgFps: null };
    }

    const avgFps = this.frameCount / this.accumSec;
    this.accumSec = 0;
    this.frameCount = 0;

    let changed = false;
    if (avgFps < 35) {
      this.lowWindows += 1;
      this.highWindows = 0;
      if (this.lowWindows >= 2) {
        const next = Math.max(this.minDpr, Number((this.currentDpr - 0.15).toFixed(2)));
        if (next < this.currentDpr) {
          this.currentDpr = next;
          changed = true;
        }
        this.lowWindows = 0;
      }
    } else if (avgFps > 52) {
      this.highWindows += 1;
      this.lowWindows = 0;
      if (this.highWindows >= 3) {
        const next = Math.min(this.maxDpr, Number((this.currentDpr + 0.10).toFixed(2)));
        if (next > this.currentDpr) {
          this.currentDpr = next;
          changed = true;
        }
        this.highWindows = 0;
      }
    } else {
      this.lowWindows = 0;
      this.highWindows = 0;
    }

    return { changed, dpr: this.currentDpr, avgFps };
  }
}
