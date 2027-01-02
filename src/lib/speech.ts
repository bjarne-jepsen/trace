// One recording, from opening the microphone to the final words. It always ends, and always releases the microphone.

type RecognitionResult = { 0: { transcript: string } };
export type Recognition = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	start(): void;
	stop(): void;
	abort(): void;
	onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
	onerror: ((event: { error?: string }) => void) | null;
	onend: (() => void) | null;
};
export type RecognitionConstructor = new () => Recognition;

/** "offline": the speech service could not be reached. "blocked": no access to the microphone. */
export type SpeechEnd = {
	text: string;
	reason: 'done' | 'offline' | 'blocked' | 'failed';
	/** Language, length and the last thing Chrome reported, to explain a recording without words. */
	details: string;
};

export type SpeechOptions = {
	Recognition: RecognitionConstructor;
	language: string;
	openMicrophone: () => Promise<MediaStream>;
	onListening: () => void;
	onText: (text: string) => void;
	/** Called exactly once, unless the recording is cancelled. */
	onEnd: (end: SpeechEnd) => void;
};

const RESTART_DELAY = 180;
// Mobile Chrome may deliver its final words after stop() returns.
const FINAL_WORDS_WAIT = 1800;

export function speechRecognition(): RecognitionConstructor | undefined {
	const speechWindow = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
	return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
}

export function startSpeech(options: SpeechOptions) {
	let recognition: Recognition | null = null;
	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let text = '';
	let earlier = '';
	let stopping = false;
	let ended = false;
	let lastError = '';
	const startedAt = Date.now();

	function releaseMicrophone() {
		stream?.getTracks().forEach((track) => track.stop());
		stream = null;
	}

	function close() {
		ended = true;
		clearTimeout(timer);
		releaseMicrophone();
		recognition?.abort();
	}

	function end(reason: SpeechEnd['reason']) {
		if (ended) return;
		close();
		const details = `${options.language}, ${Math.round((Date.now() - startedAt) / 1000)} s, ${lastError || 'no error'}`;
		options.onEnd({ text: text.trim(), reason, details });
	}

	function listen(current: Recognition) {
		current.lang = options.language;
		current.continuous = true;
		current.interimResults = true;
		current.onresult = (event) => {
			if (ended) return;
			const heard = Array.from(event.results, (result) => result[0].transcript).join('');
			text = [earlier, heard.trim()].filter(Boolean).join(' ');
			options.onText(text);
		};
		current.onerror = ({ error }) => {
			if (!ended) lastError = error || 'unknown error';
			// A pause in speaking is not an error, and recognition restarts by itself when it ends.
			if (ended || stopping || error === 'no-speech' || error === 'aborted') return;
			end(error === 'network' ? 'offline' : error === 'not-allowed' || error === 'service-not-allowed' || error === 'audio-capture' ? 'blocked' : 'failed');
		};
		current.onend = () => {
			if (ended) return;
			if (stopping) {
				// Without any words yet, the wait in stop() gives Chrome time to deliver them late.
				if (text) end('done');
				return;
			}
			earlier = text.trim();
			timer = setTimeout(() => {
				try {
					current.start();
				} catch {
					end('failed');
				}
			}, RESTART_DELAY);
		};
		current.start();
	}

	void (async () => {
		try {
			stream = await options.openMicrophone();
		} catch {
			return end('blocked');
		}
		// Cancelled while the permission question was still open.
		if (ended) return releaseMicrophone();
		try {
			recognition = new options.Recognition();
			listen(recognition);
			options.onListening();
		} catch {
			end('failed');
		}
	})();

	return {
		/** Stop listening and deliver the words. */
		stop() {
			if (ended || stopping) return;
			stopping = true;
			clearTimeout(timer);
			releaseMicrophone();
			if (!recognition) return end('done');
			recognition.stop();
			timer = setTimeout(() => end('done'), FINAL_WORDS_WAIT);
		},
		/** Stop at once and deliver nothing. */
		cancel() {
			if (!ended) close();
		}
	};
}
