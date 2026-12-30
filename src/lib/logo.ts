import { inkBox, inkOf, LOGO_MAX_BYTES } from './shared/logo.ts';

/** Big enough to stay sharp at the size guests see it, on the sharpest phones. */
const MAX_W = 760;
const MAX_H = 320;
/** The size a picture is first drawn at, before its empty edges are trimmed. */
const WORK = 1600;

function canvas(w: number, h: number) {
	const el = document.createElement('canvas');
	el.width = Math.max(1, Math.round(w));
	el.height = Math.max(1, Math.round(h));
	const ctx = el.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('This browser cannot prepare pictures.');
	ctx.imageSmoothingQuality = 'high';
	return { el, ctx };
}

async function open(file: File): Promise<HTMLImageElement> {
	const url = URL.createObjectURL(file);
	const img = new Image();
	img.src = url;
	try {
		await img.decode();
	} catch {
		throw new Error('That file did not open as a picture. Use a PNG, JPG, SVG or WebP.');
	} finally {
		URL.revokeObjectURL(url);
	}
	return img;
}

const encode = (el: HTMLCanvasElement, type: string) =>
	new Promise<Blob | null>((resolve) => el.toBlob(resolve, type, 0.9));

async function base64(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = '';
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(text);
}

/** Make a picture file ready to be an event's logo: empty edges trimmed, sized for phones. */
export async function prepareLogo(file: File) {
	const img = await open(file);
	// An SVG can come without a size of its own, and stays sharp at any.
	const vector = file.type === 'image/svg+xml';
	const [iw, ih] = [img.naturalWidth || WORK, img.naturalHeight || WORK];
	const fit = WORK / Math.max(iw, ih);
	const scale = vector ? fit : Math.min(1, fit);
	const whole = canvas(iw * scale, ih * scale);
	whole.ctx.drawImage(img, 0, 0, whole.el.width, whole.el.height);
	const pixels = whole.ctx.getImageData(0, 0, whole.el.width, whole.el.height).data;
	const box = inkBox(pixels, whole.el.width);
	if (!box) throw new Error('That picture is empty.');

	for (let size = Math.min(1, MAX_W / box.w, MAX_H / box.h); size > 0.05; size *= 0.75) {
		const { el, ctx } = canvas(box.w * size, box.h * size);
		ctx.drawImage(whole.el, box.x, box.y, box.w, box.h, 0, 0, el.width, el.height);
		for (const type of ['image/png', 'image/webp']) {
			const blob = await encode(el, type);
			if (!blob || blob.size > LOGO_MAX_BYTES) continue;
			const ink = inkOf(ctx.getImageData(0, 0, el.width, el.height).data);
			return { data: await base64(blob), w: el.width, h: el.height, ...(ink ? { ink } : {}) };
		}
	}
	throw new Error('That picture is too big. Try a smaller one.');
}
