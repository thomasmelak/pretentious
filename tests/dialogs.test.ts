import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

/** The browser's own boxes, called bare or on the window. Methods of the same name are fine. */
const NATIVE = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?(?:alert|confirm|prompt)\s*\(/;

test('the check knows a browser box when it sees one', () => {
	for (const bad of ["confirm('x')", 'if (!confirm (q))', 'window.alert(1)', 'globalThis.prompt()']) expect(bad).toMatch(NATIVE);
	for (const fine of ['ask({})', 'placeAlert(view)', 'sheet.confirm()', 'confirmed(x)']) expect(fine).not.toMatch(NATIVE);
});

test('no screen uses the browser\'s alert, confirm or prompt: use ask() or a toast', () => {
	const found = ['src', 'website'].flatMap((dir) =>
		readdirSync(dir, { recursive: true, encoding: 'utf8' })
			.filter((f) => /\.(svelte|ts|js|html)$/.test(f))
			.flatMap((f) =>
				readFileSync(`${dir}/${f}`, 'utf8')
					.split('\n')
					.flatMap((line, i) => (NATIVE.test(line) ? [`${dir}/${f}:${i + 1} ${line.trim()}`] : []))
			)
	);
	expect(found).toEqual([]);
});
