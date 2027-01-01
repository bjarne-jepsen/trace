// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanEntry, createBackup, planRestore, readBackup } from './backup';
import { interpretEntry } from './entry';
import { normalizeEntry } from './local-entries';

const NOW = new Date(2026, 9, 14, 13);
let id = 0;
function saved(text, fields = {}) {
	id += 1;
	const entry = { ...interpretEntry(text, NOW), id: `e${id}`, time: '13:00', capturedAt: NOW.toISOString(), ...fields };
	return JSON.parse(JSON.stringify(normalizeEntry(entry)));
}
const backup = (entries, photos = {}) =>
	createBackup({
		entries,
		commands: [{ word: 'Medicin', category: 'Habit' }],
		exportedAt: NOW.toISOString(),
		readPhoto: async (photoId) => photos[photoId]
	});
const jsonFile = (content) => new Blob([JSON.stringify(content)]);

describe('what is exported can be restored', () => {
	test('every kind of entry, command words and photos', async () => {
		const entries = [
			'Tinnitus 6/10', 'Løb 30 min i går', 'Husk at ringe til Anna i morgen kl. 10', 'Middag med Anna på fredag kl. 19',
			'Mangler mælk og æg', 'Om Anna: er allergisk', 'Hej', 'Training on Monday and Wednesday'
		].map((text) => saved(text));
		entries.push(
			saved('Fandt en butik med keramik', {
				photoIds: ['p1', 'p2'],
				latitude: 41.3851,
				longitude: 2.1826,
				locationAccuracy: 15,
				locationCapturedAt: NOW.toISOString(),
				mapsPinUrl: 'https://www.google.com/maps/search/?api=1&query=41.3851%2C2.1826',
				updatedAt: NOW.toISOString()
			})
		);
		const { file, missingPhotos } = await backup(entries, { p1: new Blob(['front']), p2: new Blob(['sign']) });
		const restored = await readBackup(file);
		expect(missingPhotos).toBe(0);
		expect(restored.entries).toEqual(entries);
		expect(restored.skipped).toBe(0);
		expect(restored.commands).toEqual([{ word: 'Medicin', category: 'Habit' }]);
		expect(await Promise.all(restored.photos.map(async (photo) => [photo.id, await (await photo.read()).text()]))).toEqual([
			['p1', 'front'],
			['p2', 'sign']
		]);
	});

	test('a large history, which the old limits refused', async () => {
		const entry = saved('Middag med Anna på fredag kl. 19');
		const entries = Array.from({ length: 12000 }, (_, index) => ({ ...entry, id: `big${index}` }));
		const { file } = await backup(entries);
		expect(file.size).toBeGreaterThan(5 * 1024 * 1024);
		expect((await readBackup(file)).entries).toHaveLength(12000);
	});

	test('a backup from before, as JSON', async () => {
		const entry = { ...saved('Tinnitus 6/10'), syncStatus: 'Local', externalProvider: 'Google Tasks' };
		const restored = await readBackup(jsonFile({ app: 'Trace', version: 1, entries: [entry] }));
		expect(restored.entries).toEqual([saved('Tinnitus 6/10', { id: entry.id })]);
		expect((await readBackup(jsonFile([entry]))).entries).toHaveLength(1);
	});

	test('a backup that was unpacked and packed again with compression', async () => {
		const folder = await mkdtemp(join(tmpdir(), 'trace-'));
		const { file } = await backup([saved('Hej', { photoIds: ['p1'] })], { p1: new Blob(['front '.repeat(500)]) });
		await Bun.write(join(folder, 'in.zip'), file);
		const script = 'import sys,zipfile\na=zipfile.ZipFile(sys.argv[1]); assert a.testzip() is None\nb=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\nfor n in a.namelist(): b.writestr("Trace/"+n,a.read(n))\nb.close()';
		const run = Bun.spawnSync(['python3', '-c', script, join(folder, 'in.zip'), join(folder, 'out.zip')]);
		expect(run.exitCode).toBe(0);
		const restored = await readBackup(Bun.file(join(folder, 'out.zip')));
		expect(restored.entries).toHaveLength(1);
		expect(await (await restored.photos[0].read()).text()).toBe('front '.repeat(500));
		await rm(folder, { recursive: true });
	});

	test('a photo that is missing on the phone is counted, not fatal', async () => {
		const { file, missingPhotos } = await backup([saved('Hej', { photoIds: ['gone'] })]);
		expect(missingPhotos).toBe(1);
		expect((await readBackup(file)).entries).toHaveLength(1);
	});
});

describe('damaged entries', () => {
	const damage = {
		people: 'Anna', scheduledDate: '2026-02-31', destination: 'Somewhere', category: 'Other', latitude: '41', wellbeingScore: {},
		capturedAt: 'yesterday', updatedAt: 'later', detail: 5, title: null, id: '', photoIds: ['../x'], mapsPinUrl: 'javascript:alert(1)'
	};
	for (const [field, value] of Object.entries(damage)) {
		test(`a bad ${field} is refused`, () => expect(cleanEntry({ ...saved('Hej'), [field]: value })).toBeNull());
	}

	test('are skipped and counted, and the rest is restored', async () => {
		const restored = await readBackup(jsonFile({ entries: [saved('Hej'), { ...saved('Hej'), people: 'Anna' }, null, saved('Hej igen')] }));
		expect(restored.entries).toHaveLength(2);
		expect(restored.skipped).toBe(2);
	});

	test('a file that is not a backup is refused', async () => {
		for (const file of [jsonFile({ hello: 1 }), jsonFile(null), new Blob(['hello']), new Blob([])]) {
			expect(readBackup(file)).rejects.toThrow();
		}
	});
});

describe('the newest version wins', () => {
	const at = (day) => new Date(2026, 9, day).toISOString();
	const entry = (fields) => saved('Hej', { id: 'same', capturedAt: at(1), ...fields });

	test('an older backup does not undo an edit', () => {
		const plan = planRestore([entry({ title: 'edited', updatedAt: at(5) })], [entry({ title: 'old' })]);
		expect(plan).toEqual({ save: [], added: 0, updated: 0, kept: 1 });
	});

	test('a newer backup brings its edit along', () => {
		const newer = entry({ title: 'edited', updatedAt: at(5) });
		expect(planRestore([entry({ title: 'old' })], [newer])).toEqual({ save: [newer], added: 0, updated: 1, kept: 0 });
	});

	test('the phone keeps its version when nothing says which is newer', () => {
		expect(planRestore([entry({ title: 'phone' })], [entry({ title: 'backup' })]).save).toEqual([]);
	});

	test('new entries are added, and a repeated one only once', () => {
		const newer = entry({ title: 'newer', updatedAt: at(3) });
		expect(planRestore([], [entry({}), newer])).toEqual({ save: [newer], added: 1, updated: 0, kept: 0 });
	});
});
