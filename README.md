# Trace

Trace is a mobile-first personal capture PWA for quickly recording what you do, feel, discover, and need to remember. Natural-language input is interpreted into editable traces such as habits, wellbeing observations, reminders, social plans, and general notes.

The app is designed primarily for installation in Chrome on Android and supports both speech and typed capture.

## Technology

- Bun
- Svelte and SvelteKit
- IndexedDB
- Static PWA deployment

## Local development

Install the dependencies:

```sh
bun install
```

Start the development server:

```sh
bun run dev
```

## Checks and tests

```sh
bun run check
bun run test
```

## Production build

```sh
bun run build
```

The static production site is written to `build/`.

## Data

Everything is stored on the device, in IndexedDB. There is no login, server or sync. Export a backup from **Data** in the app.
