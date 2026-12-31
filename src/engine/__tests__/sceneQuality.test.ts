import { describe, expect, it } from 'vitest';
import { CAS_SHADER, SKY_THEMES } from '../DalatSceneManager';
import { AdaptiveFpsController, resolveQualityProfile } from '../qualityProfile';

describe('DalatSceneManager clarity & CAS configuration', () => {
  it('keeps day fog density light so the sa bàn center stays crystal clear', () => {
    expect(SKY_THEMES.day.fogDensity).toBeLessThan(0.0008);
    expect(SKY_THEMES.dawn.fogDensity).toBeLessThan(0.002);
    expect(SKY_THEMES.sunset.fogDensity).toBeLessThan(0.002);
    expect(SKY_THEMES.night.fogDensity).toBeLessThan(0.002);
  });

  it('configures AMD FidelityFX CAS 5-tap shader cleanly without double tone mapping', () => {
    expect(CAS_SHADER.uniforms.tDiffuse).toBeDefined();
    expect(CAS_SHADER.uniforms.uResolution).toBeDefined();
    expect(CAS_SHADER.uniforms.uSharpness.value).toBeGreaterThanOrEqual(0.25);
    expect(CAS_SHADER.uniforms.uSharpness.value).toBeLessThanOrEqual(0.4);

    // 5-tap cross filter samples center + 4 cardinal neighbors
    expect(CAS_SHADER.fragmentShader).toContain('vec2(0.0, -texel.y)');
    expect(CAS_SHADER.fragmentShader).toContain('vec2(-texel.x, 0.0)');
    expect(CAS_SHADER.fragmentShader).toContain('vec2(texel.x, 0.0)');
    expect(CAS_SHADER.fragmentShader).toContain('vec2(0.0, texel.y)');
    expect(CAS_SHADER.fragmentShader).toContain('sqrt(');

    // Runs AFTER OutputPass (tone mapping + linear -> sRGB), so must not re-encode
    expect(CAS_SHADER.fragmentShader).not.toContain('#include <tonemapping_fragment>');
    expect(CAS_SHADER.fragmentShader).not.toContain('#include <colorspace_fragment>');
  });
});

describe('resolveQualityProfile & AdaptiveFpsController', () => {
  it('selects desktop and mobile quality tiers accurately', () => {
    const desktop = resolveQualityProfile(false, 2.5);
    expect(desktop.terrainSegments).toBe(256);
    expect(desktop.maxDpr).toBe(2.0);
    expect(desktop.minDpr).toBe(1.0);
    expect(desktop.shadowMapSize).toBe(2048);
    expect(desktop.castInstancedShadows).toBe(true);
    expect(desktop.enableCas).toBe(true);

    const mobile = resolveQualityProfile(true, 3.0);
    expect(mobile.terrainSegments).toBe(160);
    expect(mobile.maxDpr).toBe(1.5);
    expect(mobile.minDpr).toBe(0.85);
    expect(mobile.shadowMapSize).toBe(1024);
    expect(mobile.castInstancedShadows).toBe(false);
    expect(mobile.enableCas).toBe(false);
  });

  it('scales DPR down after 2 windows < 35 FPS and recovers after 3 windows > 52 FPS', () => {
    const ctrl = new AdaptiveFpsController(0.85, 1.5, 1.5);

    // Ignore tab-switch spikes > 250ms
    expect(ctrl.recordFrame(0.8).changed).toBe(false);

    // 1st slow window (~25 FPS -> dt = 0.04s, 38 frames = 1.52s): no change yet
    for (let i = 0; i < 38; i++) {
      expect(ctrl.recordFrame(0.04).changed).toBe(false);
    }

    // 2nd slow window: drops DPR by 0.15 (1.5 -> 1.35)
    let changedDown = false;
    for (let i = 0; i < 38; i++) {
      const r = ctrl.recordFrame(0.04);
      if (r.changed) changedDown = true;
    }
    expect(changedDown).toBe(true);
    expect(ctrl.getCurrentDpr()).toBeCloseTo(1.35, 2);

    // 2 fast windows (~60 FPS -> dt = 0.0166s): not enough yet
    for (let i = 0; i < 182; i++) {
      expect(ctrl.recordFrame(1 / 60).changed).toBe(false);
    }

    // 3rd fast window: recovers DPR by +0.10 (1.35 -> 1.45)
    let changedUp = false;
    for (let i = 0; i < 92; i++) {
      const r = ctrl.recordFrame(1 / 60);
      if (r.changed) changedUp = true;
    }
    expect(changedUp).toBe(true);
    expect(ctrl.getCurrentDpr()).toBeCloseTo(1.45, 2);
  });
});
