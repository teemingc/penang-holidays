<script lang="ts">
	import { m } from './paraglide/messages.js';
	import { swing, type Body, type Round } from './scene/round.js';
	import { arcAt, choose, letGoOfTime, minutesAt, minutesOf, now, picked, todayAt } from './sky.js';

	interface Props {
		/** The scene, which they're placed from the top left of */
		host: HTMLElement;
		round: Round;
		sun: Body;
		moon: Body;
		/** The time of day the sky shows, in minutes past midnight, and as it's said */
		minutes: number;
		time: string;
	}

	let { host, round, sun, moon, minutes, time }: Props = $props();

	// Which is being dragged
	let held = $state<'sun' | 'moon' | null>(null);
	// Moving the sun or moon round the sky moves the time of day, the sun opposite the moon
	let angle = 0;
	function aim(body: 'sun' | 'moon', event: PointerEvent) {
		const box = host.getBoundingClientRect();
		const to = swing(round, angle, event.clientX - box.left, event.clientY - box.top);
		if (to === angle) return;
		angle = to;
		choose(todayAt(minutesAt(angle - (body === 'moon' ? Math.PI : 0))), true);
	}
	// Aimed once a frame, however often the pointer moves, at where it last was
	let aiming = 0;
	let latest: PointerEvent | null = null;
	function grab(body: 'sun' | 'moon', event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
		held = body;
		angle = arcAt(minutesOf(now())) + (body === 'moon' ? Math.PI : 0);
		aim(body, event);
	}
	function drag(event: PointerEvent) {
		if (!held) return;
		latest = event;
		aiming ||= requestAnimationFrame(() => {
			aiming = 0;
			if (held && latest) aim(held, latest);
		});
	}
	function letGo() {
		if (!held) return;
		cancelAnimationFrame(aiming);
		aiming = 0;
		held = null;
		// Lit again in full, the bridge's shadow on the sea worked out again and the page's type
		// set for the sky, once the frame that lets go is drawn
		const later = window.requestIdleCallback ?? ((then: () => void) => setTimeout(then, 50));
		later(() => {
			if (!held) letGoOfTime();
		});
	}
	// A quarter of an hour at a time from the keyboard, an hour with shift; Escape for now
	function nudge(event: KeyboardEvent) {
		const step = event.shiftKey ? 60 : 15;
		const by: Record<string, number> = {
			ArrowRight: step,
			ArrowUp: step,
			PageUp: 60,
			ArrowLeft: -step,
			ArrowDown: -step,
			PageDown: -60
		};
		if (event.key === 'Escape' && picked()) {
			event.preventDefault();
			choose(null);
		} else if (event.key in by) {
			event.preventDefault();
			choose(todayAt(Math.round(minutesOf(now()) / 15) * 15 + by[event.key]!));
		}
	}
</script>

<!-- The sun and the moon, each moved round the sky to move the time of day, by pointer or
     with the arrow keys, and Escape for now -->
{#each [['sun', sun], ['moon', moon]] as const as [body, at] (body)}
	<div
		class={['body', { up: at.shown > 0.3, held: held === body }]}
		role="slider"
		tabindex={at.shown > 0.3 ? 0 : -1}
		aria-label={body === 'sun' ? m.sky_sun() : m.sky_moon()}
		aria-valuemin={0}
		aria-valuemax={1439}
		aria-valuenow={minutes}
		aria-valuetext={time}
		style:translate="calc({at.x}px - 50%) calc({at.y}px - 50%)"
		onpointerdown={(event) => grab(body, event)}
		onpointermove={drag}
		onpointerup={letGo}
		onpointercancel={letGo}
		onkeydown={nudge}
	></div>
{/each}

<style>
	/* Over the sun and the moon, to take hold of them by; only there while they're up */
	.body {
		position: absolute;
		/* Moved from the scene's top left to be centred on the sun or the moon, without laying
		   anything out again as it's dragged */
		left: 0;
		top: 0;
		/* in front of the title, which it can rise behind */
		z-index: 2;
		width: 3.5rem;
		height: 3.5rem;
		border-radius: var(--round);
		cursor: grab;
		touch-action: none;
		visibility: hidden;
	}

	.body.up {
		visibility: visible;
	}

	.body.held {
		cursor: grabbing;
	}

	.body:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
</style>
