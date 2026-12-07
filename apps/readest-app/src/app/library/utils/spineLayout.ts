export type SpinePose = 'upright' | 'leaning' | 'flat';

export interface SpinePalette {
  bg: string;
  text: string;
  accent: string;
}

export interface SpineTraits {
  thickness: number;
  heightFraction: number;
  defaultPose: SpinePose;
  leanDegrees: number;
  palette: SpinePalette;
}

export interface SpineInputItem {
  id: string;
  isFolder?: boolean;
  poseOverride?: SpinePose | null;
}

export interface PlacedSpineItem {
  id: string;
  isFolder: boolean;
  pose: SpinePose;
  thickness: number;
  heightFraction: number;
  leanDegrees: number;
  width: number;
  palette: SpinePalette;
}

export interface SpineRow {
  rowIndex: number;
  items: PlacedSpineItem[];
  totalWidth: number;
}

const SPINE_PALETTES: readonly SpinePalette[] = [
  { bg: '#2F4858', text: '#F7F4EA', accent: '#E0A96D' }, // Deep slate
  { bg: '#6B2D39', text: '#FAF3E8', accent: '#E6C280' }, // Burgundy cloth
  { bg: '#385144', text: '#F4F1EA', accent: '#C5B358' }, // Forest sage
  { bg: '#4E3D53', text: '#F7F3FA', accent: '#DFB2F4' }, // Plum linen
  { bg: '#8B5E3C', text: '#FFF9F0', accent: '#F2D0A4' }, // Saddle leather
  { bg: '#2C3539', text: '#F2F4F3', accent: '#A8C686' }, // Charcoal ink
  { bg: '#3E5C76', text: '#F6F9FC', accent: '#F0DCCA' }, // Classic navy
  { bg: '#7A5C3E', text: '#FAF6EE', accent: '#E9D8A6' }, // Ochre linen
  { bg: '#5C4742', text: '#F8F2EE', accent: '#D8A48F' }, // Warm espresso
  { bg: '#4A6B69', text: '#F4FAF9', accent: '#E8D5B7' }, // Verdigris
];

const FOLDER_PALETTE: SpinePalette = {
  bg: '#D9CDBF',
  text: '#2B2623',
  accent: '#8C6D4F',
};

export const SPINE_GAP_PX = 3;
export const SPINE_FLAT_GAP_PX = 8;
export const SPINE_FLAT_WIDTH_PX = 128;
export const SPINE_FOLDER_THICKNESS_PX = 48;

const SPINE_POSE_STORAGE_KEY = 'rf_spine_poses_v1';

/**
 * Deterministic 32-bit FNV-1a hash seeded per book/group ID so spine dimensions
 * and default poses stay identical across renders and reloads.
 */
export function hashSpineId(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getSpineTraits(id: string, isFolder = false): SpineTraits {
  const h = hashSpineId(id);
  const thickness = isFolder ? SPINE_FOLDER_THICKNESS_PX : 32 + (h % 21); // 32..52 px
  const heightFraction = isFolder ? 0.92 : 0.74 + ((h >>> 8) % 25) / 100; // 0.74..0.98
  const poseBucket = (h >>> 16) % 100;
  const defaultPose: SpinePose = isFolder
    ? 'upright'
    : poseBucket < 76
      ? 'upright'
      : poseBucket < 90
        ? 'leaning'
        : 'flat';
  const leanDegrees = 6 + ((h >>> 24) % 7); // 6..12 deg
  const palette = isFolder ? FOLDER_PALETTE : SPINE_PALETTES[(h >>> 4) % SPINE_PALETTES.length]!;

  return {
    thickness,
    heightFraction,
    defaultPose,
    leanDegrees,
    palette,
  };
}

/**
 * Width occupied by a placed item on the shelf plank.
 */
export function computeSpineFootprintWidth(
  pose: SpinePose,
  thickness: number,
  heightPx: number,
  leanDegrees: number,
): number {
  if (pose === 'flat') return SPINE_FLAT_WIDTH_PX;
  if (pose === 'leaning') {
    const rad = (leanDegrees * Math.PI) / 180;
    return Math.ceil(thickness * Math.cos(rad) + heightPx * Math.sin(rad) * 0.45);
  }
  return thickness;
}

/**
 * Packs items into horizontal shelf rows fitting within `shelfWidthPx`.
 * A leaning book is automatically straightened to `upright` if it would start a row unsupported.
 */
export function paginateSpines(
  items: SpineInputItem[],
  shelfWidthPx: number,
  rowHeightPx = 196,
): SpineRow[] {
  if (!items.length) return [];
  const maxWidth = Math.max(180, shelfWidthPx);

  const rows: SpineRow[] = [];
  let currentItems: PlacedSpineItem[] = [];
  let currentWidth = 0;

  const flushRow = () => {
    if (currentItems.length === 0) return;
    rows.push({
      rowIndex: rows.length,
      items: currentItems,
      totalWidth: currentWidth,
    });
    currentItems = [];
    currentWidth = 0;
  };

  for (const item of items) {
    const traits = getSpineTraits(item.id, !!item.isFolder);
    let pose = item.poseOverride ?? traits.defaultPose;
    if (item.isFolder) pose = 'upright';

    // Unsupported leading leaning book is straightened so it never floats on the left shelf wall.
    if (pose === 'leaning' && currentItems.length === 0) {
      pose = 'upright';
    }

    const itemHeight = rowHeightPx * traits.heightFraction;
    const width = computeSpineFootprintWidth(
      pose,
      traits.thickness,
      itemHeight,
      traits.leanDegrees,
    );
    const gap = currentItems.length > 0 ? (pose === 'flat' ? SPINE_FLAT_GAP_PX : SPINE_GAP_PX) : 0;

    if (currentItems.length > 0 && currentWidth + gap + width > maxWidth) {
      flushRow();
      if (pose === 'leaning') {
        pose = 'upright';
      }
    }

    const finalWidth = computeSpineFootprintWidth(
      pose,
      traits.thickness,
      itemHeight,
      traits.leanDegrees,
    );
    const finalGap =
      currentItems.length > 0 ? (pose === 'flat' ? SPINE_FLAT_GAP_PX : SPINE_GAP_PX) : 0;

    currentItems.push({
      id: item.id,
      isFolder: !!item.isFolder,
      pose,
      thickness: traits.thickness,
      heightFraction: traits.heightFraction,
      leanDegrees: traits.leanDegrees,
      width: finalWidth,
      palette: traits.palette,
    });
    currentWidth += finalGap + finalWidth;
  }

  flushRow();
  return rows;
}

export function loadSpinePoseOverrides(): Record<string, SpinePose> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SPINE_POSE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const valid: Record<string, SpinePose> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'upright' || v === 'leaning' || v === 'flat') {
        valid[k] = v;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

export function saveSpinePoseOverride(
  id: string,
  pose: SpinePose | null,
): Record<string, SpinePose> {
  const next = loadSpinePoseOverrides();
  if (pose === null) {
    delete next[id];
  } else {
    next[id] = pose;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SPINE_POSE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
