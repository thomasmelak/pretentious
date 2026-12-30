import type { EventLogo } from './types.ts';

/** The biggest logo the server keeps. Phones fetch it over beach-grade signal, so it stays small. */
export const LOGO_MAX_BYTES = 400_000;

/** Below this an ink is hard to see on the dark looks, above the other on the light one (3:1). */
const [TOO_DARK, TOO_LIGHT] = [0.2, 0.25];

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * Whether a logo on a clear background is mostly dark or mostly light, from its RGBA pixels.
 * Undefined when it brings its own background, or shows up on either.
 */
export function inkOf(rgba: Uint8ClampedArray): EventLogo['ink'] {
	let [seen, dark, light] = [0, 0, 0];
	for (let i = 0; i < rgba.length; i += 4) {
		if (rgba[i + 3] < 128) continue;
		seen++;
		const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]].map((c) => linear(c / 255));
		const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
		if (luminance < TOO_DARK) dark++;
		else if (luminance > TOO_LIGHT) light++;
	}
	if (!seen || seen > (rgba.length / 4) * 0.97) return undefined;
	if (dark >= light) return dark / seen > 0.3 ? 'dark' : undefined;
	return light / seen > 0.3 ? 'light' : undefined;
}

/** The box around everything that is not clear, or null for an empty picture. */
export function inkBox(rgba: Uint8ClampedArray, width: number) {
	let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
	for (let i = 3; i < rgba.length; i += 4) {
		if (rgba[i] < 8) continue;
		const at = (i - 3) / 4;
		const [x, y] = [at % width, Math.floor(at / width)];
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
	}
	return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
