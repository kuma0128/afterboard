// Colour means age. The newest photo is always blue, whatever its number.
const AGES = ['#2f5bff', '#00967a', '#cf3a9c', '#94682a'];

export const PENCIL = '#e0281a';
export const INK = '#131313';

export function ageColor(index, count) {
  return AGES[Math.min(AGES.length - 1, Math.max(0, count - 1 - index))];
}

export function toRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export const DISPLAY_FONT =
  'Bahnschrift, "DIN Alternate", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif';
export const TEXT_FONT = '"Sitka Text", Charter, "Iowan Old Style", Georgia, serif';
