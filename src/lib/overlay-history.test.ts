// @ts-nocheck -- This file runs in Bun's test runtime, outside the browser bundle.
import { describe, expect, test } from 'bun:test';
import { createOverlayHistory } from './overlay-history';

/** A browser history with the page before Trace at position -1. */
function setup() {
	const states = [null];
	let position = 0;
	let sheets = 0;
	const overlays = createOverlayHistory(
		{
			pushState(state) { states.splice(position + 1); states.push(state); position += 1; },
			go(steps) { position += steps; overlays.popped(states[position]); }
		},
		() => (sheets -= 1)
	);
	return {
		open(count) { sheets = count; overlays.sync(sheets); },
		back() { position -= 1; if (position >= 0) { overlays.popped(states[position]); overlays.sync(sheets); } },
		get sheets() { return sheets; },
		get left() { return position < 0; },
		get position() { return position; }
	};
}

describe('the back gesture', () => {
	test('closes one sheet at a time before leaving the app', () => {
		const app = setup();
		app.open(1);
		app.open(2);
		app.back();
		expect([app.sheets, app.left]).toEqual([1, false]);
		app.back();
		expect([app.sheets, app.left]).toEqual([0, false]);
		app.back();
		expect(app.left).toBe(true);
	});

	test('leaves no dead steps when saving closes two sheets at once', () => {
		const app = setup();
		app.open(1);
		app.open(2);
		app.open(0);
		expect(app.position).toBe(0);
		app.back();
		expect(app.left).toBe(true);
	});
});
