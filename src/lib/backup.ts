import { normalizeCommands, type CommandWord } from './commands';
import { localDateKey, parseDateKey } from './dates';
import { ENTRY_CATEGORIES, type TimelineEntry } from './entry';
import { createZip, isZip, readZip } from './zip';

export type BackupPhoto = { id: string; read(): Promise<Blob> };
export type Backup = {
	entries: TimelineEntry[];
	commands: CommandWord[];
	photos: BackupPhoto[];
	/** Entries in the file that were damaged and left out. */
	skipped: number;
};

const DATA_FILE = 'trace.json';
const PHOTO_FILE = /(?:^|\/)photos\/([\w-]+)\.jpg$/;
const MAPS_URL = 'https://www.google.com/maps/';

type Check = (value: unknown) => boolean;
const text: Check = (value) => typeof value === 'string';
const number: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const flag: Check = (value) => typeof value === 'boolean';
const moment: Check = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const dateKey: Check = (value) =>
	value === '' || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && localDateKey(parseDateKey(value)) === value);
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);
const oneOf = (...options: string[]): Check => (value) => typeof value === 'string' && options.includes(value);
const mapsUrl: Check = (value) => typeof value === 'string' && value.startsWith(MAPS_URL);
const confidence = oneOf('High', 'Medium', 'Low', 'User selected');

// Typed as a full record, so a new entry field cannot be forgotten here and silently dropped from restores.
const FIELDS: Record<keyof TimelineEntry, Check> = {
	id: (value) => typeof value === 'string' && value !== '',
	category: oneOf(...ENTRY_CATEGORIES),
	title: text,
	detail: text,
	when: text,
	transcript: text,
	time: text,
	capturedAt: moment,
	updatedAt: moment,
	people: listOf(text),
	person: text,
	listItems: listOf(text),
	status: oneOf('Planned', 'Completed', 'Tentative'),
	reminder: flag,
	calendar: flag,
	eventTime: text,
	classificationConfidence: confidence,
	classificationReason: text,
	destination: oneOf('Timeline', 'Calendar', 'Reminder', 'List'),
	destinationConfidence: confidence,
	destinationReason: text,
	scheduledDate: dateKey,
	scheduledDates: listOf(dateKey),
	scheduledTime: text,
	scheduledTimeAssumed: flag,
	scheduledTimeAlternative: text,
	wellbeingScore: number,
	activityMinutes: number,
	durationMinutes: number,
	seriesId: text,
	occurrenceIndex: number,
	occurrenceCount: number,
	placeAddress: text,
	latitude: number,
	longitude: number,
	locationAccuracy: number,
	locationCapturedAt: moment,
	mapsSearchUrl: mapsUrl,
	mapsPinUrl: mapsUrl,
	photoIds: listOf((value) => typeof value === 'string' && /^[\w-]+$/.test(value))
};
// The oldest entries have no destination; it is worked out when they are saved.
const REQUIRED: (keyof TimelineEntry)[] = ['id', 'category', 'title', 'detail', 'when', 'transcript', 'time', 'capturedAt'];

/** The entry with only the fields Trace knows, or null when any of them is damaged. */
export function cleanEntry(value: unknown): TimelineEntry | null {
	if (!value || typeof value !== 'object') return null;
	const source = value as Record<string, unknown>;
	const entry: Record<string, unknown> = {};
	for (const [field, check] of Object.entries(FIELDS)) {
		const content = source[field];
		if (content === undefined || content === null) {
			if (REQUIRED.includes(field as keyof TimelineEntry)) return null;
			continue;
		}
		if (!check(content)) return null;
		entry[field] = content;
	}
	return entry as TimelineEntry;
}

export async function createBackup(content: {
	entries: TimelineEntry[];
	commands: CommandWord[];
	exportedAt: string;
	readPhoto: (id: string) => Promise<Blob | undefined>;
}): Promise<{ file: Blob; missingPhotos: number }> {
	const { entries, commands, exportedAt, readPhoto } = content;
	let missingPhotos = 0;
	async function* files() {
		yield {
			name: DATA_FILE,
			data: new Blob([JSON.stringify({ app: 'Trace', version: 2, exportedAt, entries, commands }, null, 2)], { type: 'application/json' })
		};
		for (const id of new Set(entries.flatMap((entry) => entry.photoIds ?? []))) {
			const data = await readPhoto(id);
			if (data) yield { name: `photos/${id}.jpg`, data };
			else missingPhotos += 1;
		}
	}
	return { file: await createZip(files()), missingPhotos };
}

/** Reads a zip backup, or a JSON backup from an older version. Throws when the file is not a Trace backup at all. */
export async function readBackup(file: Blob): Promise<Backup> {
	let data = file;
	let photos: BackupPhoto[] = [];
	if (await isZip(file)) {
		const files = (await readZip(file)).filter(({ name }) => !name.startsWith('__MACOSX/'));
		const dataFile = files.find(({ name }) => name === DATA_FILE || name.endsWith(`/${DATA_FILE}`));
		if (!dataFile) throw new Error('No entries in this zip file');
		data = await dataFile.read();
		photos = files.flatMap(({ name, read }) => {
			const id = name.match(PHOTO_FILE)?.[1];
			return id ? [{ id, read: async () => new Blob([await read()], { type: 'image/jpeg' }) }] : [];
		});
	}
	const parsed = JSON.parse(await data.text()) as unknown;
	const content = (Array.isArray(parsed) ? { entries: parsed } : parsed) as { entries?: unknown; commands?: unknown } | null;
	if (!Array.isArray(content?.entries)) throw new Error('No entries in this file');
	const entries = content.entries.map(cleanEntry).filter((entry) => entry !== null);
	return {
		entries,
		commands: normalizeCommands(content.commands) ?? [],
		photos,
		skipped: content.entries.length - entries.length
	};
}

export function lastChanged(entry: TimelineEntry) {
	return Math.max(Date.parse(entry.capturedAt), entry.updatedAt ? Date.parse(entry.updatedAt) : 0);
}

/** The newest version of an entry wins. When nothing says which is newer, the one on the phone stays. */
export function planRestore(current: TimelineEntry[], incoming: TimelineEntry[]) {
	const onPhone = new Map(current.map((entry) => [entry.id, entry]));
	const newest = new Map<string, TimelineEntry>();
	for (const entry of incoming) {
		const other = newest.get(entry.id);
		if (!other || lastChanged(entry) > lastChanged(other)) newest.set(entry.id, entry);
	}
	const save = [...newest.values()].filter((entry) => {
		const existing = onPhone.get(entry.id);
		return !existing || lastChanged(entry) > lastChanged(existing);
	});
	const added = save.filter((entry) => !onPhone.has(entry.id)).length;
	return { save, added, updated: save.length - added, kept: newest.size - save.length };
}
