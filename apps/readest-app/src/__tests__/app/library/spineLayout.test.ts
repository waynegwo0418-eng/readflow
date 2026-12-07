import { describe, expect, it } from 'vitest';
import {
  SPINE_FOLDER_THICKNESS_PX,
  getSpineTraits,
  paginateSpines,
} from '@/app/library/utils/spineLayout';

describe('spineLayout', () => {
  it('generates deterministic traits per item ID and distinguishes folders', () => {
    const a1 = getSpineTraits('book-hash-123');
    const a2 = getSpineTraits('book-hash-123');
    expect(a1).toEqual(a2);
    expect(a1.thickness).toBeGreaterThanOrEqual(36);
    expect(a1.thickness).toBeLessThanOrEqual(52);

    const folder = getSpineTraits('group-abc', true);
    expect(folder.thickness).toBe(SPINE_FOLDER_THICKNESS_PX);
    expect(folder.defaultPose).toBe('upright');
  });

  it('never starts a row with an unsupported leaning spine and reserves lean clearance', () => {
    const rows = paginateSpines(
      [
        { id: 'b1', poseOverride: 'leaning' },
        { id: 'b2', poseOverride: 'leaning' },
      ],
      400,
    );
    expect(rows.length).toBe(1);
    expect(rows[0]!.items[0]!.pose).toBe('upright');
    expect(rows[0]!.items[1]!.pose).toBe('leaning');
    expect(rows[0]!.items[1]!.width).toBeGreaterThan(rows[0]!.items[1]!.thickness);
  });

  it('packs items into rows that fit within shelf width', () => {
    const items = Array.from({ length: 18 }, (_, i) => ({ id: `book-${i}` }));
    const shelfWidth = 240;
    const rows = paginateSpines(items, shelfWidth);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      expect(row.totalWidth).toBeLessThanOrEqual(shelfWidth);
    }
  });
});
