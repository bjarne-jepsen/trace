// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { startSpeech } from './speech';

const wait = (time = 0) => new Promise((resolve) => setTimeout(resolve, time));

function setup({ permission = Promise.resolve() } = {}) {
	const log = { starts: 0, aborted: false, micOpen: false, listening: 0, ends: [], text: '' };
	let recognition;
	class Recognition {
		constructor() { recognition = this; }
		start() { log.starts += 1; }
		stop() { setTimeout(() => this.onend(), 5); }
		abort() { log.aborted = true; }
	}
	const speech = startSpeech({
		Recognition,
		language: 'da-DK',
		openMicrophone: async () => {
			await permission;
			log.micOpen = true;
			return { getTracks: () => [{ stop: () => (log.micOpen = false) }] };
		},
		onListening: () => (log.listening += 1),
		onText: (text) => (log.text = text),
		onEnd: (end) => log.ends.push(end)
	});
	const say = (...parts) => recognition.onresult({ results: parts.map((transcript) => [{ transcript }]) });
	return { log, speech, say, get recognition() { return recognition; } };
}

describe('a recording', () => {
	test('delivers the words once and releases the microphone', async () => {
		const { log, speech, say } = setup();
		await wait();
		expect(log).toMatchObject({ starts: 1, listening: 1, micOpen: true });
		say('Tinnitus ', 'seks');
		speech.stop();
		expect(log.micOpen).toBe(false);
		await wait(20);
		expect(log.ends).toMatchObject([{ text: 'Tinnitus seks', reason: 'done' }]);
	});

	test('cancelled while permission is pending: the microphone closes and nothing starts', async () => {
		let allow;
		const { log, speech } = setup({ permission: new Promise((resolve) => (allow = resolve)) });
		speech.cancel();
		allow();
		await wait(5);
		expect(log).toMatchObject({ starts: 0, listening: 0, micOpen: false, ends: [] });
	});

	test('without a connection it ends once and keeps the words already heard', async () => {
		const recording = setup();
		await wait();
		recording.say('Husk mælk');
		recording.recognition.onerror({ error: 'network' });
		recording.recognition.onend();
		await wait(250);
		expect(recording.log).toMatchObject({ starts: 1, micOpen: false, ends: [{ text: 'Husk mælk', reason: 'offline' }] });
	});

	test('a pause restarts recognition and keeps the earlier words', async () => {
		const recording = setup();
		await wait();
		recording.say('Husk mælk');
		recording.recognition.onerror({ error: 'no-speech' });
		recording.recognition.onend();
		await wait(250);
		recording.say('og æg');
		expect(recording.log).toMatchObject({ starts: 2, text: 'Husk mælk og æg', ends: [] });
		recording.speech.cancel();
	});

	test('cancelled during a pause it does not restart', async () => {
		const recording = setup();
		await wait();
		recording.recognition.onend();
		recording.speech.cancel();
		await wait(250);
		expect(recording.log).toMatchObject({ starts: 1, aborted: true, ends: [] });
	});

	test('words that arrive after Chrome says it has ended are still delivered', async () => {
		const { log, speech, say } = setup();
		await wait();
		speech.stop();
		await wait(20);
		expect(log.ends).toEqual([]);
		say('Tinnitus seks');
		await wait(1900);
		expect(log.ends).toMatchObject([{ text: 'Tinnitus seks', reason: 'done' }]);
	});

	test('when nothing was heard, it tells what Chrome reported', async () => {
		const recording = setup();
		await wait();
		recording.recognition.onerror({ error: 'no-speech' });
		recording.speech.stop();
		await wait(1900);
		expect(recording.log.ends).toMatchObject([{ text: '', reason: 'done' }]);
		expect(recording.log.ends[0].details).toMatch(/^da-DK, \d+ s, no-speech$/);
	});

	test('no access to the microphone is reported', async () => {
		const { log } = setup({ permission: Promise.reject(new Error('denied')) });
		await wait(5);
		expect(log.ends).toMatchObject([{ text: '', reason: 'blocked' }]);
	});
});
