import { describe, expect, it } from 'vitest';
import {
  COVER_FLOW_EDGE_LIMIT,
  computeCoverFlowTransform,
  coverFlowReleaseTarget,
  coverFlowResist,
  coverFlowVisibleRange,
} from '@/app/library/utils/coverFlowGeometry';

describe('coverFlowGeometry', () => {
  it('centers distance 0 with full scale, alpha, and zero rotation', () => {
    const tf = computeCoverFlowTransform(0, 200);
    expect(tf.x).toBe(0);
    expect(tf.depth).toBe(0);
    expect(tf.rotationY).toBe(0);
    expect(tf.scale).toBe(1);
    expect(tf.alpha).toBe(1);
    expect(tf.zIndex).toBe(1000);
  });

  it('produces symmetric opposing x and rotationY for negative vs positive distances', () => {
    const left = computeCoverFlowTransform(-1, 200);
    const right = computeCoverFlowTransform(1, 200);
    expect(left.x).toBeCloseTo(-right.x, 5);
    expect(left.rotationY).toBeCloseTo(-right.rotationY, 5);
    expect(left.depth).toBeCloseTo(right.depth, 5);
    expect(left.scale).toBeCloseTo(right.scale, 5);
  });

  it('fades alpha cleanly to 0 at distance >= 4.5', () => {
    expect(computeCoverFlowTransform(4.5, 200).alpha).toBe(0);
    expect(computeCoverFlowTransform(5, 200).alpha).toBe(0);
    expect(computeCoverFlowTransform(4, 200).alpha).toBeCloseTo(0.5, 5);
  });

  it('windows visible range within [-4.5, +4.5] clamped to list bounds', () => {
    expect(coverFlowVisibleRange(0, 0)).toBeNull();
    expect(coverFlowVisibleRange(0, 10)).toEqual([0, 5]);
    expect(coverFlowVisibleRange(10, 20)).toEqual([5, 15]);
    expect(coverFlowVisibleRange(19, 20)).toEqual([14, 19]);
  });

  it('applies rubber-band resistance beyond list edges', () => {
    expect(coverFlowResist(-2, 5)).toBeGreaterThan(-COVER_FLOW_EDGE_LIMIT);
    expect(coverFlowResist(-2, 5)).toBeLessThan(0);
    expect(coverFlowResist(6, 5)).toBeGreaterThan(4);
    expect(coverFlowResist(6, 5)).toBeLessThan(4 + COVER_FLOW_EDGE_LIMIT);
  });

  it('projects discrete release targets from velocity and clamps within range', () => {
    expect(coverFlowReleaseTarget(1.1, 0, 10, true)).toBe(1);
    expect(coverFlowReleaseTarget(1.1, 10, 10, true)).toBe(3);
    expect(coverFlowReleaseTarget(0.2, -20, 10, true)).toBe(0);
    expect(coverFlowReleaseTarget(8.8, 20, 10, true)).toBe(9);
  });
});
