import { describe, expect, it } from 'vitest';
import { CAS_SHADER, SKY_THEMES } from '../DalatSceneManager';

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
