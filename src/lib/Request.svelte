<script lang="ts">
	interface Props {
		/** language of the page, also used to name the holidays */
		language: Language;
		/** path to request, such as /2026?lang=ms */
		path: string;
		/** The full URL it's at, to show */
		url: string;
		/** The headers the response comes with, as name and value, shown until it's sent */
		previewHeaders: [string, string][];
		reducedMotion: boolean;
	}

	import { onDestroy, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { fade } from 'svelte/transition';
	import type { Language } from './languages.js';
	import { m } from './paraglide/messages.js';
	import type { Locale } from './paraglide/runtime.js';
	import { morpher, scrambler, tokenize, type Token } from './terminal.js';

	let { language, path, url, previewHeaders, reducedMotion }: Props = $props();

	// Shown as just the path; Copy gives the full URL
	const endpoint = $derived(url.slice(new URL(url).origin.length));
	// With the docs, the path says which parts are yours to choose; sent, it's the one requested
	const TEMPLATE = $derived(`/{year}${language === 'en' ? '' : `?lang=${language}`}`);

	// What each field of the response means, in the order they come, shown until the request's
	// sent and again whenever they're asked for. Short enough to fit a phone without wrapping
	// english and chinese names come with the malay originalName
	// in the page's language, or in another to measure by
	const docs = (language: Language, locale?: Locale) => {
		const originalName =
			language === 'ms'
				? ''
				: `\n      "originalName": string,  // ${m.docs_original_name({}, { locale })}`;
		return `{
  "holidays": [
    {
      "date": string,  // YYYY-MM-DD
      "endDate": string,  // ${m.docs_end_date({}, { locale })}
      "name": string,  // ${m.docs_name({}, { locale })}${originalName}
      "type": "federal" | "state" | "school",
      "tentative": boolean  // ${m.docs_tentative({}, { locale })}
    }
  ]
}`;
	};
	const DOCS = $derived(docs(language));

	let stage = $state<'idle' | 'sending' | 'done'>('idle');
	// The docs, or the response to the last request
	let view = $state<'docs' | 'response'>('docs');
	let elapsed = $state(0);
	let status = $state('');

	// The headers worth showing, in this order
	const SHOWN = [
		'content-type',
		'content-language',
		'cache-control',
		'access-control-allow-origin'
	];
	const pick = (get: (name: string) => string | null | undefined) =>
		SHOWN.flatMap((name) => {
			const value = get(name);
			return value ? [[name, value] as [string, string]] : [];
		});
	// What the response comes with, shown with the docs
	const exampleHeaders = $derived(
		pick((name) => previewHeaders.find(([key]) => key === name)?.[1])
	);

	// The body, status line and headers as they're drawn, scrambling as they change. The real
	// values above are what's read out
	// svelte-ignore state_referenced_locally
	let shown = $state(DOCS);
	// svelte-ignore state_referenced_locally
	let shownPath = $state(TEMPLATE);
	let shownStatus = $state('');
	let shownTime = $state('');
	// Replaced whole on every frame, never changed in place
	let shownHeaders = $state.raw<[string, string][]>([]);

	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	// The full URL, to paste wherever it's needed
	// Confirmed in place for a moment, then back to how it was
	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	async function copy() {
		try {
			await navigator.clipboard.writeText(url);
		} catch {
			// Where the clipboard API isn't allowed, the old way: select it and copy
			const field = document.createElement('textarea');
			field.value = url;
			field.style.position = 'fixed';
			field.style.opacity = '0';
			document.body.append(field);
			field.select();
			document.execCommand('copy');
			field.remove();
		}
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), 1600);
	}

	// Which change is the latest: an older one still settling stops when a new one starts
	let run = 0;

	// Gone from the page, nothing's left running: whatever's settling stops, and so does the tick
	onDestroy(() => {
		run++;
		clearTimeout(copiedTimer);
	});

	interface Drawn {
		path: string;
		body: string;
		status: string;
		time: string;
		headers: [string, string][];
	}

	// From the docs to the response, from one response to the next, or back to the docs: what's
	// there glitches through random characters and settles on what's next, without anything moving
	async function settle(next: Drawn, id: number) {
		const show = () => {
			shownPath = next.path;
			shown = next.body;
			shownStatus = next.status;
			shownTime = next.time;
			shownHeaders = next.headers;
		};
		if (reducedMotion) return show();
		const scrambled = {
			path: morpher(shownPath, next.path),
			body: scrambler(next.body),
			status: scrambler(next.status),
			time: scrambler(next.time),
			headers: next.headers.map(([name, value]) => [name, scrambler(value)] as const)
		};
		const started = performance.now();
		for (let t = 0; t < 300; t = performance.now() - started) {
			shownPath = scrambled.path(t);
			shown = scrambled.body(t);
			shownStatus = scrambled.status(t);
			shownTime = scrambled.time(t);
			shownHeaders = scrambled.headers.map(([name, value]) => [name, value(t)]);
			await wait(32);
			if (id !== run) return;
		}
		show();
	}

	async function send() {
		const id = ++run;
		stage = 'sending';
		// As they are now: a switch of language changes them before the response is in
		const sent = { url: path, path: endpoint };
		const started = performance.now();
		let took = 0;
		let answer = '';
		let headers: [string, string][] = [];
		const body = await fetch(sent.url)
			.then(async (res) => {
				took = Math.round(performance.now() - started);
				answer = `${res.status} ${res.statusText || (res.ok ? 'OK' : '')}`.trim();
				headers = pick((name) => res.headers.get(name));
				const text = await res.text();
				try {
					return JSON.stringify(JSON.parse(text), null, 2);
				} catch {
					return text;
				}
			})
			.catch(() => {
				took = Math.round(performance.now() - started);
				answer = m.no_response();
				headers = [];
				return m.no_response_body();
			});
		// Another request has taken this one's place, or it's gone from the page
		if (id !== run) return;
		stage = 'done';
		view = 'response';
		elapsed = took;
		status = answer;
		await settle({ path: sent.path, body, status, time: `${elapsed} ms`, headers }, id);
	}

	function readDocs() {
		stage = 'idle';
		view = 'docs';
		settle({ path: TEMPLATE, body: DOCS, status: '', time: '', headers: exampleHeaders }, ++run);
	}

	const tokens = $derived(tokenize(shown));
	const docsTokens = $derived(tokenize(DOCS));
	// english has the most lines, with originalName, so the box is sized by whichever of it and
	// the docs shown is taller: switching language then leaves the page its height, where a
	// shorter page would jump when scrolled to the foot
	const tallestTokens = tokenize(docs('en', 'en'));

	// on a language switch the docs glitch into the new words, or a response shown or on its way
	// is fetched again
	// svelte-ignore state_referenced_locally
	let named = language;
	$effect(() => {
		if (language === named) return;
		named = language;
		untrack(() => (view === 'docs' && stage !== 'sending' ? readDocs() : send()));
	});
</script>

<div class="request">
	{#snippet command()}
		<!-- The parts in braces are placeholders, quieter than the rest -->
		<code
			><span class="method">GET</span>
			{#each shownPath.split(/(\{[^}]*\})/) as part, i (i)}<span
					class={{ slot: part.startsWith('{') }}>{part}</span
				>{/each}</code
		>
	{/snippet}

	<!-- The copy icon, or a tick once it's copied, each drawing centred in its box -->
	{#snippet icons()}
		<svg class={['icon', { gone: copied }]} viewBox="0 -0.5 16 16" aria-hidden="true">
			<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
			<path
				d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"
			/>
		</svg>
		<svg class={['icon', { gone: !copied }]} viewBox="0 0.375 16 16" aria-hidden="true">
			<path d="m3 8.5 3.25 3.25L13 5" />
		</svg>
	{/snippet}

	<div class="line">
		<div class="command">
			{@render command()}
			<!-- Copy sits with the path it copies; the icon swaps to a tick in place -->
			<button class="copy" onclick={copy}>
				<span class="icons">{@render icons()}</span>
				{copied ? m.copied() : m.copy()}
			</button>
			<span class="visually-hidden" role="status">{copied ? m.copied() : ''}</span>
		</div>
	</div>

	<!-- One key heads the column: Send while the docs are up, Show fields once the response is.
	     Both labels share its place, as wide as the longer, and swap there, so nothing on the row
	     moves when they do or when the status lands beside them -->
	<div class="bar">
		<button class="send" onclick={view === 'docs' ? send : readDocs} disabled={stage === 'sending'}>
			<!-- Both are there, to size the key by; only the one shown is read out -->
			<span class={['label', { gone: view !== 'docs' }]} aria-hidden={view !== 'docs'}>
				<span class="keycap" aria-hidden="true">↵</span>
				{m.try_it_out()}
			</span>
			<span class={['label', { gone: view === 'docs' }]} aria-hidden={view === 'docs'}>
				<!-- An open book, drawn in the same hairline as the copy icon -->
				<span class="keycap" aria-hidden="true">
					<svg class="book" viewBox="0 0 16 16">
						<path
							d="M8 4.25C6.5 3.1 4.5 2.8 2.5 3v9.25c2-.2 4 .1 5.5 1.25 1.5-1.15 3.5-1.45 5.5-1.25V3c-2-.2-4 .1-5.5 1.25Z"
						/>
						<path d="M8 4.25v9.25" />
					</svg>
				</span>
				{m.show_fields()}
			</span>
		</button>
		{#if shownStatus}
			<p class="status" in:fade={{ duration: reducedMotion ? 0 : 180, easing: cubicOut }}>
				<span>{shownStatus}</span>
				<span class="time">{shownTime}</span>
			</p>
		{/if}
	</div>

	<!-- Always there, so the page doesn't shift when the response arrives: until then, the docs -->
	{#snippet json(tokens: Token[])}{#each tokens as token, i (i)}<span class={token.kind}
				>{token.text}</span
			>{token.rest}{/each}{/snippet}

	{#snippet headerList(headers: [string, string][])}
		{#each headers as [name, value] (name)}
			<p class="header"><span>{name}:</span> {value}</p>
		{/each}
	{/snippet}

	<!-- Fading back while the request's on its way, until the response glitches in over it -->
	<div class={['terminal', { waiting: stage === 'sending' }]}>
		<!-- Unseen, the docs as they first show and in english, to size the box by on a phone -->
		{#each [docsTokens, tallestTokens] as fit, i (i)}
			<div class="fit" aria-hidden="true">
				<div class="headers">
					{@render headerList(exampleHeaders)}
				</div>
				<pre>{@render json(fit)}</pre>
			</div>
		{/each}
		<div class="scroll">
			<!-- With the docs, the headers the response comes with -->
			<div class="headers">
				{@render headerList(shownStatus ? shownHeaders : exampleHeaders)}
			</div>
			<pre>{@render json(tokens)}</pre>
		</div>
	</div>
	<!-- Read out once when the response arrives, not as it streams in -->
	<span class="visually-hidden" role="status"
		>{stage === 'sending' ? m.sending() : stage === 'done' ? `${status}, ${elapsed} ms` : ''}</span
	>
</div>

<style>
	.request {
		display: grid;
		grid-template-rows: auto auto auto minmax(0, 1fr);
		gap: 1rem;
		width: 100%;
		font-family: 'IBM Plex Mono', ui-monospace, monospace;
	}

	.line {
		position: relative;
	}

	/* Copy sits on the path's baseline, whatever size either is set at */
	.command {
		display: flex;
		align-items: baseline;
		gap: 0.625rem;
		font-size: clamp(1.5rem, 2.3vw, 2rem);
		line-height: 1.2;
	}

	code {
		color: var(--ink);
		font: inherit;
	}

	.method {
		font-weight: 600;
		color: var(--accent);
	}

	.slot {
		color: var(--ink-soft);
	}

	button {
		padding: 0;
		border: 0;
		font: inherit;
		cursor: pointer;
		/* A press is felt the moment it happens, however fast the response comes back */
		transition: transform 0.15s cubic-bezier(0.25, 0.46, 0.45, 0.94);
	}

	button:active:not(:disabled) {
		transform: scale(0.97);
	}

	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 3px;
	}

	/* Small as they're drawn, each can be touched across the 44px a finger needs */
	.copy,
	.send {
		position: relative;
	}

	.copy::before,
	.send::before {
		content: '';
		position: absolute;
		inset: 50% 0 auto;
		height: max(100%, 2.75rem);
		translate: 0 -50%;
	}

	/* A quiet word after the path, with its glyph */
	.copy {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		min-height: 1.75rem;
		padding: 0 0.5rem;
		font-size: 0.875rem;
		line-height: 1.2;
		border-radius: var(--radius);
		background: none;
		color: var(--ink-soft);
	}

	.copy:hover {
		color: var(--ink);
		background: color-mix(in srgb, var(--ink) 10%, transparent);
	}

	.icons {
		display: inline-grid;
	}

	/* The icons swap with a short crossfade and the slightest blur, no movement */
	.icon {
		grid-area: 1 / 1;
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition:
			opacity 0.18s ease-out,
			filter 0.18s ease-out;
	}

	.icon.gone {
		opacity: 0;
		filter: blur(2px);
	}

	/* Sent the way a terminal sends a line: a press of Return, drawn as a key in the same
	   hairline ink as the rest of the column rather than a filled button */
	.bar {
		display: flex;
		align-items: center;
		gap: 1rem;
		min-height: 2.25rem;
	}

	.send {
		display: inline-grid;
		border-radius: var(--radius);
		background: none;
		color: var(--accent);
		font-size: 0.8125rem;
		font-weight: 600;
		line-height: 1;
	}

	/* The labels swap with the same short crossfade and blur as the copy icon, no movement */
	.label {
		grid-area: 1 / 1;
		justify-self: start;
		display: inline-flex;
		align-items: center;
		gap: 0.625rem;
		transition:
			opacity 0.18s ease-out,
			filter 0.18s ease-out;
	}

	.label.gone {
		opacity: 0;
		filter: blur(2px);
		pointer-events: none;
	}

	.book {
		width: 0.875rem;
		height: 0.875rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.keycap {
		display: inline-grid;
		place-items: center;
		width: 1.75rem;
		height: 1.5rem;
		border: 1px solid color-mix(in srgb, var(--ink) 35%, transparent);
		border-bottom-width: 2px;
		border-radius: var(--radius);
		color: var(--ink);
		font-size: 1rem;
		font-weight: 400;
		transition:
			border-color 0.15s ease-out,
			background-color 0.15s ease-out;
	}

	.send:hover .keycap {
		border-color: color-mix(in srgb, var(--ink) 60%, transparent);
		background: color-mix(in srgb, var(--ink) 8%, transparent);
	}

	/* Pressed, the key goes down rather than the whole thing shrinking */
	.send:active:not(:disabled) {
		transform: none;
	}

	.send:active:not(:disabled) .keycap {
		border-bottom-width: 1px;
		translate: 0 1px;
	}

	.send:disabled {
		cursor: default;
		opacity: 0.5;
		transition: opacity 0.15s ease-out;
	}

	@media (prefers-reduced-motion: reduce) {
		.icon,
		.label {
			transition: none;
		}

		/* Pressed, it dims instead of shrinking */
		button:active:not(:disabled) {
			transform: none;
			opacity: 0.7;
		}
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* The response, streaming in as plain text, fading out where it scrolls */
	/* The rest of the column on a wide screen */
	.terminal {
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		min-height: 0;
		mask-image: linear-gradient(#000 85%, transparent);
		color: var(--ink-soft);
		font-size: 0.75rem;
		line-height: 1.55;
	}

	.terminal p {
		margin: 0;
	}

	.fit {
		display: none;
	}

	.scroll {
		min-height: 0;
		overflow: auto;
		scrollbar-width: thin;
		scrollbar-color: color-mix(in srgb, var(--ink) 25%, transparent) transparent;
	}

	/* Stacked, as tall as the docs, so there's no gap under them and nothing moves when the
	   response arrives: a longer one scrolls. The unseen copy sets the height, and the
	   response, sized to contain nothing, fills it. The fade falls in the room left under the
	   last line, which shows in full once it's scrolled to. A phone on its side, too short to
	   hold the docs, does the same, and the page scrolls to them */
	@media (max-width: 56.25em), (orientation: landscape) and (max-height: 31.25em) {
		.terminal {
			grid-template-rows: auto;
			mask-image: linear-gradient(#000 calc(100% - 1.5rem), transparent);
		}

		.fit,
		.scroll {
			grid-area: 1 / 1;
			padding-bottom: 1.5rem;
		}

		.fit {
			display: block;
			visibility: hidden;
		}

		.scroll {
			contain: size;
		}
	}

	.status {
		display: flex;
		gap: 0.75rem;
		margin: 0;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--ink);
	}

	.time {
		color: var(--ink-soft);
		font-weight: 400;
	}

	.headers {
		padding-bottom: 0.75rem;
	}

	.header span {
		color: var(--ink);
	}

	pre {
		margin: 0;
		font: inherit;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.headers,
	pre {
		transition: opacity 0.3s ease-out;
	}

	.waiting .headers,
	.waiting pre {
		opacity: 0.35;
	}

	@media (prefers-reduced-motion: reduce) {
		.headers,
		pre {
			transition: none;
		}
	}

	.comment {
		color: var(--ink-faint);
	}

	.string {
		color: var(--accent);
	}

	.number,
	.literal {
		color: var(--ink);
	}
</style>
