import { describe, expect, it } from 'vitest';
import { colorHex, normalizePalette, orderedPalette, hexToRgb, isHexColor, DEFAULT_PALETTE } from '@/src/core/colors';

describe('colors edge cases', () => {
  it('isHexColor rejects 3-digit, 8-digit, no hash, non-strings, trailing junk', () => {
    for (const bad of ['#fff', '#ff00ff00', 'ff00ff', '#ff00fg', '#ff00ff;}', ' #ff00ff', '#ff00ff\n', 5, null, undefined, {}]) {
      expect(isHexColor(bad)).toBe(false);
    }
    expect(isHexColor('#FfAa00')).toBe(true);
  });
  it('colorHex is a CSS injection guard: junk -> yellow', () => {
    const y = colorHex('yellow');
    for (const bad of ['red; background:url(x)', '#fff', '</style>', '', undefined, null]) {
      expect(colorHex(bad as string)).toBe(y);
    }
  });
  it('colorHex ignores prototype keys', () => {
    for (const bad of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(colorHex(bad)).toBe('#facc15');
  });
  it('normalizePalette ignores prototype keys', () => {
    expect(normalizePalette(['constructor', '#aaaaaa'])).toEqual(['#aaaaaa']);
  });
  it('colorHex lowercases and maps legacy names', () => {
    expect(colorHex('#ABCDEF')).toBe('#abcdef');
    expect(colorHex('pink')).toBe('#f472b6');
    expect(colorHex('Pink')).toBe(colorHex('yellow')); // names are case-sensitive
  });
  it('normalizePalette: dedupes case-insensitively, maps legacy, drops junk, never empty', () => {
    expect(normalizePalette(['#AAAAAA', '#aaaaaa', 'green', '#4ade80', 'zzz', 5])).toEqual(['#aaaaaa', '#4ade80']);
    expect(normalizePalette([])).toEqual(DEFAULT_PALETTE);
    expect(normalizePalette(null)).toEqual(DEFAULT_PALETTE);
    expect(normalizePalette('#aaaaaa')).toEqual(DEFAULT_PALETTE);
    expect(normalizePalette(['x', 'y'])).toEqual(DEFAULT_PALETTE);
  });
  it('normalizePalette does not alias DEFAULT_PALETTE', () => {
    const p = normalizePalette([]);
    p.push('#000000');
    expect(normalizePalette([])).toHaveLength(DEFAULT_PALETTE.length);
  });
  it('orderedPalette puts default first, keeps rest order, does not add absent default', () => {
    expect(orderedPalette(['#111111', '#222222', '#333333'], '#222222')).toEqual(['#222222', '#111111', '#333333']);
    expect(orderedPalette(['#111111', '#222222'], '#999999')).toEqual(['#111111', '#222222']);
    expect(orderedPalette(['#111111', '#222222'], '#222222'.toUpperCase())).toEqual(['#222222', '#111111']);
  });
  it('hexToRgb', () => {
    expect(hexToRgb('#ff8000')).toBe('255,128,0');
    expect(hexToRgb('#FF8000')).toBe('255,128,0');
    expect(hexToRgb('bad')).toBe('250,204,21');
  });
});
