import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MAX_ELEV_M, MAX_WORLD_Y, MIN_ELEV_M, MIN_WORLD_Y } from '../../data/dalatGeodata';
import { applyTerrainContourShader, buildDalatTerrain } from '../terrainBuilder';

function createMockCanvasDocument() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    measureText: (text: string) => ({ width: text.length * 10 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    save: noop,
    restore: noop,
    setLineDash: noop,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
  };
  return {
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        return { width: 256, height: 256, getContext: () => ctx };
      }
      return {};
    },
  };
}

describe('applyTerrainContourShader', () => {
  it('sets customProgramCacheKey and injects fwidth contour + dual-azimuth hillshade GLSL into ShaderLib.standard', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyTerrainContourShader(mat);

    expect(mat.customProgramCacheKey()).toBe('dalat-terrain-contour-hillshade-v1');

    const mockShader: THREE.WebGLProgramParametersWithUniforms = {
      uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;

    mat.onBeforeCompile(mockShader, {} as THREE.WebGLRenderer);

    // Uniforms configured from geodata elevation bounds & two-tier intervals
    expect(mockShader.uniforms.uMinElevM.value).toBe(MIN_ELEV_M);
    expect(mockShader.uniforms.uMaxElevM.value).toBe(MAX_ELEV_M);
    expect(mockShader.uniforms.uMinWorldY.value).toBe(MIN_WORLD_Y);
    expect(mockShader.uniforms.uMaxWorldY.value).toBe(MAX_WORLD_Y);
    expect(mockShader.uniforms.uMinorIntervalM.value).toBe(50.0);
    expect(mockShader.uniforms.uMajorIntervalM.value).toBe(150.0);

    // Vertex shader computes local-space elevation & normal varyings (invariant under 180° flip)
    expect(mockShader.vertexShader).toContain('varying float vTerrainElevM;');
    expect(mockShader.vertexShader).toContain('varying vec3 vTerrainLocalNormal;');
    expect(mockShader.vertexShader).toContain('varying vec3 vTerrainLocalPos;');
    expect(mockShader.vertexShader).toContain('vTerrainLocalNormal = normalize(objectNormal);');

    // Fragment shader uses fwidth() for pixel-sharp 50m / 150m contours + hillshade before lighting/shadows
    expect(mockShader.fragmentShader).toContain('float terrainContourMask(');
    expect(mockShader.fragmentShader).toContain('fwidth(scaled)');
    expect(mockShader.fragmentShader).toContain('uMinorIntervalM');
    expect(mockShader.fragmentShader).toContain('uMajorIntervalM');
    expect(mockShader.fragmentShader).toContain('hillFactor');
    expect(mockShader.fragmentShader).toContain('antiMoire');

    // Ensure contour/hillshade code sits strictly after color_fragment (before shadows & lights)
    const colorIdx = mockShader.fragmentShader.indexOf('#include <color_fragment>');
    const contourIdx = mockShader.fragmentShader.indexOf('float minorContour =');
    const lightsIdx = mockShader.fragmentShader.indexOf('#include <lights_fragment_begin>');
    expect(colorIdx).toBeGreaterThan(-1);
    expect(contourIdx).toBeGreaterThan(colorIdx);
    expect(lightsIdx).toBeGreaterThan(contourIdx);

    mat.dispose();
  });
});

describe('buildDalatTerrain resolution tiers', () => {
  it('defaults to 256 segments for desktop and honors custom 160 segments for mobile', () => {
    vi.stubGlobal('document', createMockCanvasDocument());
    try {
      const desktop = buildDalatTerrain();
      const desktopPos = desktop.terrainMesh.geometry.getAttribute('position');
      expect(desktopPos.count).toBe(257 * 257);
      desktop.dispose();

      const mobile = buildDalatTerrain({ segments: 160 });
      const mobilePos = mobile.terrainMesh.geometry.getAttribute('position');
      expect(mobilePos.count).toBe(161 * 161);
      mobile.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
