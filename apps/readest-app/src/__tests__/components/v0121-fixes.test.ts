import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveThemePalette } from '@/store/themeStore';

const appRoot = path.resolve(__dirname, '../../..');

describe('v0.12.1 regression guards', () => {
  it('Toast removes daisyUI toast-center and uses logical insetInlineEnd', () => {
    const src = fs.readFileSync(path.join(appRoot, 'src/components/Toast.tsx'), 'utf8');
    expect(src).not.toContain('toast-center');
    expect(src).not.toContain('sm:toast-end');
    expect(src).toContain('inset-x-4');
    expect(src).toContain('insetInlineEnd');
    expect(src).not.toMatch(/\bright\s*:/);
    expect(src).toContain("_( 'Dismiss' )".replace(/ /g, ''));
  });

  it('SenseGroupQuickSheet defaults doubleClickSaveQuote to enabled unless explicitly false', () => {
    const src = fs.readFileSync(
      path.join(appRoot, 'src/app/reader/components/SenseGroupQuickSheet.tsx'),
      'utf8',
    );
    expect(src).toContain('doubleClickSaveQuote !== false');
  });

  it('ReadingHeatmap avoids CSS color-mix() and computes concrete hex palette', () => {
    const src = fs
      .readFileSync(path.join(appRoot, 'src/components/stats/ReadingHeatmap.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).not.toContain('color-mix(');
    const palette = resolveThemePalette('grass', true);
    expect(palette.primary).toMatch(/^#[0-9a-f]{6}$/i);
    expect(palette['base-100']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(palette['base-content']).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('NativeTts.kt matches Baybook v3.6.2-beta.1 ABI with no missing cancel symbol', () => {
    const kt = fs.readFileSync(
      path.join(
        appRoot,
        'src-tauri/plugins/tauri-plugin-native-tts/android/src/main/java/app/baybook/data/speech/NativeTts.kt',
      ),
      'utf8',
    );
    expect(kt).not.toContain('external fun cancel(');
    expect(kt).toContain('texts: Array<String>');
    expect(kt).toContain('fun isWanted(): Boolean');
    expect(kt).toContain('fun onPcm(pcm: ByteArray)');
  });
});
