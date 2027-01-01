// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { createZip, readZip } from './zip';

async function* from(files) {
	for (const [name, content] of Object.entries(files)) yield { name, data: new Blob([content]) };
}

describe('zip files', () => {
	test('keep names and contents, including Danish letters and empty files', async () => {
		const files = await readZip(await createZip(from({ 'a.txt': 'hej', 'mappe/æøå.txt': 'blå', tom: '' })));
		const contents = await Promise.all(files.map(async (file) => [file.name, await (await file.read()).text()]));
		expect(contents).toEqual([['a.txt', 'hej'], ['mappe/æøå.txt', 'blå'], ['tom', '']]);
	});

	test('a damaged file is refused, and the others still read', async () => {
		const bytes = new Uint8Array(await (await createZip(from({ a: 'first', b: 'second' }))).arrayBuffer());
		bytes[31] ^= 1;
		const [a, b] = await readZip(new Blob([bytes]));
		expect(a.read()).rejects.toThrow('damaged');
		expect(await (await b.read()).text()).toBe('second');
	});

	test('a file that was cut short is refused', async () => {
		const zip = await createZip(from({ a: 'first' }));
		expect(readZip(zip.slice(0, zip.size - 30))).rejects.toThrow();
	});
});
