// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { interpretEntry, type TimelineEntry } from './entry';
import { normalizeEntry } from './local-entries';

const RETIRED = ['externalProvider', 'externalId', 'syncStatus', 'reminderMinutes', 'googlePlaceId'];

describe('retired Google and sync fields', () => {
	test('are dropped from entries saved or backed up by older versions, and nothing else is', () => {
		const kept = {
			id: '1',
			category: 'Place',
			title: 'Butik med keramik',
			detail: 'Place to revisit',
			when: 'Captured',
			transcript: 'Fandt en butik med keramik',
			destination: 'Calendar',
			scheduledDate: '2026-10-16',
			scheduledTime: '10:00',
			durationMinutes: 60,
			latitude: 55.1,
			longitude: 12.5,
			mapsSearchUrl: 'https://www.google.com/maps/search/?api=1&query=x',
			calendar: true,
			reminder: false,
			time: '13:00',
			capturedAt: '2026-10-14T11:00:00.000Z'
		};
		const old = {
			...kept,
			externalProvider: 'Google Calendar',
			externalId: 'abc',
			syncStatus: 'Ready',
			reminderMinutes: 30,
			googlePlaceId: 'xyz'
		} as unknown as TimelineEntry;
		expect(normalizeEntry(old)).toEqual(kept as TimelineEntry);
	});

	test('are not added to new captures', () => {
		for (const text of ['Husk at ringe til Anna i morgen kl. 10', 'Middag med Anna på fredag kl. 19', 'Tinnitus 6/10', 'Mangler mælk']) {
			const draft = interpretEntry(text, new Date(2026, 9, 14, 13));
			expect(RETIRED.filter((field) => field in draft)).toEqual([]);
		}
	});
});
