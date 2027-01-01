// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { answerQuestion, detectQuestion } from './ask';

const TODAY = '2026-10-12';
let id = 0;
function entry(transcript: string, fields: Record<string, unknown> = {}) {
	id += 1;
	return {
		id: `e${id}`,
		category: 'Note',
		title: transcript,
		detail: 'General timeline entry',
		when: '',
		transcript,
		time: '09:00',
		capturedAt: `${fields.day ?? TODAY}T07:00:00.000Z`,
		destination: 'Timeline',
		scheduledDate: fields.day,
		...fields
	};
}
const ask = (question: string, entries: unknown[]) => {
	const detected = detectQuestion(question);
	if (!detected) throw new Error(`Not a question: ${question}`);
	return answerQuestion(detected, entries, TODAY);
};

describe('recognising questions', () => {
	test('question forms are recognised', () => {
		expect(detectQuestion('Hvornår var jeg sidst hos tandlægen?')?.kind).toBe('last');
		expect(detectQuestion('hvornår var jeg sidst hos tandlægen')?.kind).toBe('last');
		expect(detectQuestion('When is my next dentist appointment')?.kind).toBe('next');
		expect(detectQuestion('Hvor står bilen')?.kind).toBe('where');
		expect(detectQuestion('Hvor er nøglerne')?.kind).toBe('where');
		expect(detectQuestion('Har jeg taget medicin i dag')?.kind).toBe('today');
		expect(detectQuestion('Hvad ved jeg om Anna')?.kind).toBe('about');
		expect(detectQuestion('Hvad mangler vi?')?.kind).toBe('list');
		expect(detectQuestion('Hvordan har min tinnitus været?')?.kind).toBe('trend');
		expect(detectQuestion('What did Anna say about the trip?')?.kind).toBe('search');
	});

	test('captures that start like questions stay captures', () => {
		expect(detectQuestion('Hvor er det dejligt vejr i dag')).toBeNull();
		expect(detectQuestion('Har ondt i hovedet')).toBeNull();
		expect(detectQuestion('Have dinner with Tom on Friday')).toBeNull();
		expect(detectQuestion('Hvad med middag fredag')).toBeNull();
		expect(detectQuestion('Mangler mælk')).toBeNull();
	});
});

describe('answers come from your own entries', () => {
	const entries = [
		entry('Tandlæge kl 10', { day: '2026-09-03', category: 'Reminder', destination: 'Calendar', scheduledTime: '10:00' }),
		entry('Tandlæge igen', { day: '2026-11-20', category: 'Reminder', destination: 'Calendar' }),
		entry('Bilen står på P-plads niveau 3', { day: '2026-10-11' }),
		entry('Tog medicin', { day: TODAY }),
		entry('Anna er allergisk over for nødder', { category: 'Person', person: 'Anna', people: ['Anna'], day: '2026-10-01' }),
		entry('Middag med Anna', { category: 'Social', people: ['Anna'], day: '2026-10-16', destination: 'Calendar' }),
		entry('Tinnitus 6', { category: 'Wellbeing', wellbeingScore: 6, day: '2026-10-11' }),
		entry('Tinnitus 4', { category: 'Wellbeing', wellbeingScore: 4, day: '2026-10-09' }),
		entry('Tinnitus 7', { category: 'Wellbeing', wellbeingScore: 7, day: '2026-10-02' }),
		entry('Mælk', { category: 'Shopping', destination: 'List', status: 'Planned' }),
		entry('Æg', { category: 'Shopping', destination: 'List', status: 'Completed' })
	];

	test('when last: the most recent past match, with how long ago', () => {
		const answer = ask('Hvornår var jeg sidst hos tandlægen?', entries);
		expect(answer.summary).toContain('39 days ago');
		expect(answer.entries[0].transcript).toBe('Tandlæge kl 10');
	});

	test('when next: the nearest future match', () => {
		const answer = ask('Hvornår skal jeg til tandlæge næste gang?', entries);
		expect(answer.entries[0].transcript).toBe('Tandlæge igen');
		expect(answer.summary).toContain('in 39 days');
	});

	test('where: the latest mention', () => {
		expect(ask('Hvor står bilen?', entries).summary).toContain('P-plads niveau 3');
	});

	test('today: what was noted, or when it was last noted', () => {
		expect(ask('Har jeg taget medicin i dag?', entries).summary).toBe('You noted today: “Tog medicin”.');
		expect(ask('Har jeg været hos tandlægen i dag?', entries).summary).toMatch(/^Nothing noted today\. Last time: Thu 3 Sept? at 10:00, 39 days ago/);
	});

	test('about a person: notes and plans together', () => {
		const answer = ask('Hvad ved jeg om Anna?', entries);
		expect(answer.summary).toContain('1 note about Anna');
		expect(answer.summary).toContain('Next together');
		expect(answer.entries.map((item) => item.transcript)).toContain('Anna er allergisk over for nødder');
		expect(ask('Hvad ved jeg om Mads?', entries).summary).toContain('Om Mads');
	});

	test('the shopping list lists only what is left to buy', () => {
		const answer = ask('Hvad mangler vi?', entries);
		expect(answer.summary).toBe('1 to buy: Mælk.');
	});

	test('a score trend compares the last 7 days with the week before', () => {
		const answer = ask('Hvordan har min tinnitus været?', entries);
		expect(answer.kind).toBe('trend');
		expect(answer.summary).toContain('5 / 10 on average over the last 7 days (2 scores)');
		expect(answer.summary).toContain('down from 7 the week before');
	});

	test('says so when nothing matches', () => {
		expect(ask('Hvornår var jeg sidst i svømmehallen?', entries).summary).toContain('Nothing in your traces matches');
	});
});

describe('small words', () => {
	test('do not need to match', () => {
		const answer = answerQuestion(detectQuestion('Hvornår var jeg sidst hos frisøren?'), [entry('Frisør 14/10', { day: '2026-10-05' })], TODAY);
		expect(answer.partial).toBe(false);
	});
});

describe('never claims more than the traces say', () => {
	const medicine = 'Har jeg taget min medicin?';

	test('a short word does not match a longer one', () => {
		const answer = ask(medicine, [entry('Middag med Anna i dag', { day: TODAY })]);
		expect(answer.summary).toContain('Nothing in your traces matches');
		expect(answer.entries).toEqual([]);
		expect(ask('Hvor står bilen?', [entry('Billetterne ligger i skuffen')]).entries).toEqual([]);
	});

	test('an open reminder is a plan, not something done', () => {
		const open = entry('Husk at tage medicin i dag', { day: TODAY, category: 'Reminder', destination: 'Reminder', status: 'Planned' });
		expect(ask(medicine, [open]).summary).toBe('Nothing noted today. Not marked done: “Husk at tage medicin i dag”, planned for today.');
		const done = { ...open, status: 'Completed' };
		expect(ask(medicine, [done]).summary).toBe('Marked done: “Husk at tage medicin i dag”, planned for today.');
	});

	test('a negation is quoted, so it cannot be misread', () => {
		const answer = ask(medicine, [entry('Jeg har ikke taget min medicin')]);
		expect(answer.summary).toBe('You noted today at 09:00: “Jeg har ikke taget min medicin”.');
	});

	test('a calendar entry later today has not happened', () => {
		const answer = ask('Har jeg været hos tandlægen?', [
			entry('Tandlæge i dag kl. 15', { day: TODAY, destination: 'Calendar', scheduledTime: '15:00' })
		]);
		expect(answer.summary).toBe('Nothing noted today. Planned for today at 15:00: “Tandlæge i dag kl. 15”.');
	});

	test('last time skips reminders that were never done', () => {
		const answer = ask('Hvornår ringede jeg sidst til tandlægen?', [
			entry('Husk at ringe til tandlægen', { day: '2026-10-11', category: 'Reminder', destination: 'Reminder', status: 'Planned' }),
			entry('Ringede til tandlægen', { day: '2026-10-02' })
		]);
		expect(answer.summary).toContain('10 days ago');
		expect(answer.entries.map((item) => item.transcript)).toEqual(['Ringede til tandlægen']);
		const never = ask('Hvornår ringede jeg sidst til tandlægen?', [
			entry('Husk at ringe til tandlægen', { day: '2026-10-11', category: 'Reminder', destination: 'Reminder', status: 'Planned' })
		]);
		expect(never.summary).toMatch(/^Never noted\. Not marked done/);
	});

	test('where prefers what was noted over a plan', () => {
		const answer = ask('Hvor er mine nøgler?', [
			entry('Husk nøgler i morgen', { day: '2026-10-13', category: 'Reminder', destination: 'Reminder', status: 'Planned' }),
			entry('Lagde nøglerne i skuffen', { day: '2026-10-11' })
		]);
		expect(answer.summary).toContain('Lagde nøglerne i skuffen');
	});

	test('a partial match says it is not certain', () => {
		for (const question of ['Har jeg betalt forsikringen for bilen?', 'Hvornår betalte jeg sidst forsikring for bilen?', 'Hvor ligger forsikringen for bilen?']) {
			const answer = ask(question, [entry('Vaskede bilen')]);
			expect(answer.partial).toBe(true);
			expect(answer.summary).toMatch(/^Nothing certain/);
			expect(answer.entries).toHaveLength(1);
		}
	});
});
