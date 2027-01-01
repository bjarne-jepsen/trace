type HistoryLike = Pick<History, 'pushState' | 'go'>;

const depthOf = (state: unknown) => {
	const depth = (state as { traceOverlay?: unknown } | null)?.traceOverlay;
	return typeof depth === 'number' ? depth : 0;
};

/** Gives every open sheet its own step in the browser history, so Android's back gesture closes one sheet at a time. */
export function createOverlayHistory(history: HistoryLike, closeTop: () => void) {
	let steps = 0;
	return {
		/** Call with the number of open sheets whenever it changes. */
		sync(open: number) {
			if (open < steps) {
				const back = open - steps;
				steps = open;
				history.go(back);
			}
			while (steps < open) {
				steps += 1;
				history.pushState({ traceOverlay: steps }, '');
			}
		},
		/** Call with the state of a popstate event. */
		popped(state: unknown) {
			const target = depthOf(state);
			while (steps > target) {
				steps -= 1;
				closeTop();
			}
		}
	};
}
