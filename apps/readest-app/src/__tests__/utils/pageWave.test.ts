// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { computeWaveEdge, PageWaveRenderer } from '@/utils/pageWave';

describe('computeWaveEdge — Lumi_Books WavePageRevealShader geometry', () => {
  test('sweeps monotonically across the page width in both directions with sine wave', () => {
    const width = 400;
    const height = 800;

    // Forward LTR turn (fromRight = true): edge moves from right offscreen to left offscreen
    const startFwd = computeWaveEdge(height * 0.25, height, width, 0, true);
    const midFwd = computeWaveEdge(height * 0.25, height, width, 0.5, true);
    const endFwd = computeWaveEdge(height * 0.25, height, width, 1, true);

    expect(startFwd.edge).toBeGreaterThan(width);
    expect(midFwd.edge).toBeCloseTo(width / 2 + height * 0.014, 1);
    expect(endFwd.edge).toBeLessThan(0);

    // Backward turn (fromRight = false): edge moves from left offscreen to right offscreen
    const startBack = computeWaveEdge(height * 0.5, height, width, 0, false);
    const endBack = computeWaveEdge(height * 0.5, height, width, 1, false);
    expect(startBack.edge).toBeLessThan(0);
    expect(endBack.edge).toBeGreaterThan(width);
  });

  test('clamps edge band cleanly for narrow containers', () => {
    const narrow = computeWaveEdge(100, 300, 60, 0.5, true);
    expect(narrow.band).toBe(30);
  });
});

describe('PageWaveRenderer — 2D Canvas fallback lifecycle', () => {
  test('attaches, uploads texture, renders across progress, and disposes cleanly', () => {
    const container = document.createElement('div');
    const clearRect = vi.fn();
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const scale = vi.fn();
    const setTransform = vi.fn();
    const addColorStop = vi.fn();
    const createLinearGradient = vi.fn(() => ({ addColorStop }));

    const mockCtx2d = {
      clearRect,
      drawImage,
      fillRect,
      save,
      restore,
      scale,
      setTransform,
      createLinearGradient,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
    };

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn((type: string) => {
      if (type === 'webgl') return null;
      if (type === '2d') return mockCtx2d as unknown as RenderingContext;
      return null;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const renderer = new PageWaveRenderer();
      renderer.attach(container, 400, 800, 2);
      expect(renderer.isUsable()).toBe(true);
      expect(container.querySelector('[data-page-wave-canvas]')).not.toBeNull();

      const source = document.createElement('canvas');
      renderer.setTexture(source);

      renderer.render(0, { x: 1, y: 0.5 }, false);
      expect(drawImage).toHaveBeenCalled();

      renderer.render(0.5, { x: 1, y: 0.5 }, false);
      expect(createLinearGradient).toHaveBeenCalled();
      expect(fillRect).toHaveBeenCalled();

      renderer.render(1, { x: 1, y: 0.5 }, true);

      renderer.dispose();
      expect(renderer.isUsable()).toBe(false);
      expect(container.querySelector('[data-page-wave-canvas]')).toBeNull();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });
});
