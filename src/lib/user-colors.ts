export interface UserColorToken {
  bg: string;
  text: string;
  softBg: string;
  softText: string;
  border: string;
}

/** Curated non-semantic swatches (teal, cyan, blue, indigo, violet, plum) — no red, green, or orange/amber. */
export const USER_COLOR_SWATCHES = [
  { label: 'Brand Navy', hex: '#095c7b' },
  { label: 'Teal', hex: '#0d9488' },
  { label: 'Cyan', hex: '#0891b2' },
  { label: 'Sky', hex: '#0284c7' },
  { label: 'Royal Blue', hex: '#2563eb' },
  { label: 'Cobalt', hex: '#1d4ed8' },
  { label: 'Indigo', hex: '#4f46e5' },
  { label: 'Violet', hex: '#7c3aed' },
  { label: 'Purple', hex: '#9333ea' },
  { label: 'Plum', hex: '#a21caf' },
] as const;

const userColorRegistry = new Map<string, string>();

export function registerUserColor(
  name?: string | null,
  email?: string | null,
  color?: string | null
) {
  if (!color) return;
  if (name?.trim()) userColorRegistry.set(name.trim().toLowerCase(), color);
  if (email?.trim()) userColorRegistry.set(email.trim().toLowerCase(), color);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) =>
    lNorm - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rN = r / 255;
  const gN = g / 255;
  const bN = b / 255;
  const max = Math.max(rN, gN, bN);
  const min = Math.min(rN, gN, bN);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rN) h = (gN - bN) / d + (gN < bN ? 6 : 0);
  else if (max === gN) h = (bN - rN) / d + 2;
  else h = (rN - gN) / d + 4;
  return [Math.round((h / 6) * 360), Math.round(s * 100), Math.round(l * 100)];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function buildTokenFromHsl(hue: number, saturation: number, lightness: number, overrideBg?: string): UserColorToken {
  const [r, g, b] = hslToRgb(hue, saturation, lightness);
  const lum = relativeLuminance(r, g, b);
  return {
    bg: overrideBg || rgbToHex(r, g, b),
    text: lum > 0.36 ? '#0f172a' : '#ffffff',
    softBg: `hsl(${hue}, 70%, 95%)`,
    softText: `hsl(${hue}, 65%, 26%)`,
    border: `hsl(${hue}, 55%, 82%)`,
  };
}

function tokenFromColorString(color: string): UserColorToken | null {
  const trimmed = color.trim();
  const rgb = hexToRgb(trimmed);
  if (rgb) {
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return buildTokenFromHsl(h, s, l, trimmed);
  }
  const hslMatch = trimmed.match(/^hsl\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%\s*\)$/i);
  if (hslMatch) {
    return buildTokenFromHsl(Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3]), trimmed);
  }
  return null;
}

/**
 * Generates a permanent, unique non-semantic hex color (175°–325° hue) for a user.
 * Saved to `users/{uid}.avatarColor` on first login so it never shifts.
 */
export function generateDefaultUserColor(
  uid?: string | null,
  name?: string | null,
  email?: string | null
): string {
  const key = (uid || name || email || 'User').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const goldenFraction = (unsigned * 0.618033988749895) % 1;
  const hue = Math.round(175 + goldenFraction * 150);
  const saturation = 62 + (unsigned % 20);
  const lightness = 40 + ((unsigned >>> 8) % 14);
  const [r, g, b] = hslToRgb(hue, saturation, lightness);
  return rgbToHex(r, g, b);
}

/**
 * Resolves a user's color token: prefers an explicit/saved `customColor` or
 * registered user-level `avatarColor`, falling back to deterministic hashing.
 */
export function getUserColor(
  name?: string | null,
  email?: string | null,
  customColor?: string | null
): UserColorToken {
  const registered =
    customColor ||
    (name?.trim() ? userColorRegistry.get(name.trim().toLowerCase()) : undefined) ||
    (email?.trim() ? userColorRegistry.get(email.trim().toLowerCase()) : undefined);

  if (registered) {
    const parsed = tokenFromColorString(registered);
    if (parsed) return parsed;
  }

  const key = (name || email || 'User').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const goldenFraction = (unsigned * 0.618033988749895) % 1;
  const hue = Math.round(175 + goldenFraction * 150);
  const saturation = 62 + (unsigned % 20);
  const lightness = 40 + ((unsigned >>> 8) % 14);
  return buildTokenFromHsl(hue, saturation, lightness);
}

export function getUserInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}
