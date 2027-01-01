<script lang="ts">
	import { onMount, type ComponentProps } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import * as THREE from 'three';
	import { m } from './paraglide/messages.js';
	import SkyBodies from './SkyBodies.svelte';
	import { arcAt, dragged, minutesOf, now, paletteAt, phaseOf, sunAt, waterOf } from './sky.js';
	import { createBridge } from './scene/bridge.js';
	import { createEffects } from './scene/effects.js';
	import { createFlag } from './scene/flag.js';
	import { createHeavens } from './scene/heavens.js';
	import { createInput } from './scene/input.js';
	import { createLights } from './scene/lights.js';
	import { SKY_LAYER, createMist } from './scene/mist.js';
	import { placeOn, roundIn } from './scene/round.js';
	import { createSea } from './scene/sea.js';
	import { createShouts } from './scene/shouts.js';
	import { createSmoke } from './scene/smoke.js';
	import { createTraffic } from './scene/traffic.js';
	import { createVehicles } from './scene/vehicles.js';
	import { createViews } from './scene/views.js';

	interface Props {
		reducedMotion: boolean;
		/** The page's header, which cars fly through as cloud; its `.flag` flaps in their gust */
		header?: HTMLElement;
		/** The window the scene is seen through; the bridge's canvas reaches up to its top */
		pane?: HTMLElement;
		/** Called once the scene has drawn its first frame */
		onready?: () => void;
		/**
		 * Called whenever the sky changes, with the colour of the sky, from 0 to 255, `y` CSS
		 * pixels down the page, for the type over it
		 */
		onsky?: (colourAt: (y: number) => number[]) => void;
	}

	let { reducedMotion, header, pane, onready, onsky }: Props = $props();

	// The canvases are hidden until the first frame is on them, and then fade in as the still
	// fades out: some browsers paint a canvas white for a moment before anything is drawn to it
	let shown = $state(false);

	let host: HTMLButtonElement;
	let canvas: HTMLCanvasElement;
	let heaven: HTMLCanvasElement;
	let depths: HTMLCanvasElement;
	// What the page's events reach of the scene, once it's set up
	let live:
		| {
				input: ReturnType<typeof createInput>;
				/** Lights it for the time of day the sky shows */
				light(): void;
				/** The same, when that's been picked */
				follow(): void;
		  }
		| undefined;

	function keydown(event: KeyboardEvent) {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		live?.input.throwOne();
	}

	// The sun and moon on their round of the sky, and the time of day it shows
	let bodies = $state.raw<ComponentProps<typeof SkyBodies>>();

	// Lit afresh after a navigation, which can change the time of day being previewed, so the
	// scene's sky never disagrees with the page's
	afterNavigate(() => live?.light());

	// The Penang Bridge across the strait, at the time of day it is in Penang: see ./scene/
	onMount(() => {
		const reduced = () => reducedMotion;
		const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
		renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
		renderer.toneMapping = THREE.ACESFilmicToneMapping;
		// Vehicles in the sea are cut off at the waterline
		renderer.localClippingEnabled = true;

		const scene = new THREE.Scene();
		const lights = createLights(scene);
		const views = createViews();
		const { camera } = views;
		// How far the bridge's canvas reaches up over the scene, behind the header
		let above = 0;

		// Where the sun is over Penang at the time of day the sky shows, and the colours it gives it
		let sun = sunAt(now());
		let palette = paletteAt(sun);

		const bridge = createBridge(scene);
		const traffic = createTraffic(scene, bridge);
		// The sky's things are drawn into the mist, on a canvas of their own beneath the sea
		const before = new Set(scene.children);
		const heavens = createHeavens(scene, camera, bridge.glow);
		for (const child of scene.children) {
			if (!before.has(child)) child.traverse((object) => object.layers.set(SKY_LAYER));
		}
		// Only the sky and the sea mist out: the bridge already fades into the distance by
		// the scene's fog, and misting it too hid it on wide screens
		const sea = createSea(views.broad, bridge.lampHeads);
		const mist = createMist(heaven, depths, scene, views.wide, sea);
		const effects = createEffects(scene, bridge.glow);
		const cloth = header?.querySelector<HTMLElement>('.flag');
		const flag = cloth ? createFlag(cloth, reduced) : null;
		const smoke = header ? createSmoke(header, host, flag, reduced) : null;
		const vehicles = createVehicles({
			scene,
			camera,
			host,
			bridge,
			traffic,
			effects,
			sea,
			smoke,
			palette: () => palette,
			reduced,
			above: () => above
		});
		const shouts = createShouts(scene, camera, host, traffic);
		const input = createInput(host, camera, traffic, vehicles);

		// The sun on its round of the sky, at the time of day it shows, and the moon opposite. The sky
		// is warmest around the sun, with a path of gold across the water when it's low
		let line = 0;
		function placeSun() {
			const date = now();
			// without going behind the title and the languages
			const top = header
				? header.getBoundingClientRect().bottom - host.getBoundingClientRect().top
				: 0;
			const round = roundIn(host.clientWidth, line, top);
			const angle = arcAt(minutesOf(date));
			const [day, night] = [placeOn(round, angle), placeOn(round, angle + Math.PI)];
			heavens.place(views.towards(day), day.shown, views.towards(night), night.shown);
			bodies = {
				host,
				round,
				sun: day,
				moon: night,
				minutes: Math.round(minutesOf(date)),
				time: new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
					hour: 'numeric',
					minute: '2-digit',
					timeZone: 'Asia/Kuala_Lumpur'
				}).format(date)
			};
			const warmth = Math.max(0, 1 - Math.abs(sun.elevation) / ((12 * Math.PI) / 180));
			const low = angle <= Math.PI ? (1 - Math.sin(angle)) ** 2 : 0;
			// The horizon glows less after dark, and never white: by full night, only a faint
			// haze low over the strait
			const dark = Math.min(1, Math.max(0, -sun.elevation / ((8 * Math.PI) / 180)));
			mist.sun(views.share(day.x), warmth, day.shown * low, 1 - 0.8 * dark);
			// down the page, from the top of the sky's canvas, measured the once
			const from = heaven.getBoundingClientRect().top + scrollY;
			onsky?.((y) => mist.colourAt(y - from));
		}

		// Lit for the time of day the sky shows
		function light() {
			sun = sunAt(now());
			palette = paletteAt(sun);
			heavens.light(sun, palette);
			const { direction, night, twilight, overhead } = lights.light(sun, palette);
			sea.light(phaseOf(sun));
			// Only the sun casts a shadow worth seeing on the sea, and it's only worked out again once
			// the sun's let go of, as it takes too long to do every frame. At night there's none to work
			// out, and the day's would be left as a hole in the sea
			if (night || !dragged())
				sea.shadow(direction, night ? 0 : Math.min(1, palette.strength / 1.2));

			// The bridge's lights come on as the sky darkens
			bridge.light(palette.lamps);
			traffic.light(palette.lamps);
			traffic.at(minutesOf(now()));
			const exposure = night ? 1.1 : 0.9;
			renderer.toneMappingExposure = exposure * (1 - 0.3 * twilight);
			// The top is the page's own, shaded through twilight as it is, so the mist melts into
			// it; the rest is the scene's own, in all its colour, as the type is set for it
			mist.light(
				{
					top: overhead,
					mid: palette.mid,
					horizon: palette.horizon,
					sea: waterOf(palette, sun.elevation)
				},
				exposure
			);
			placeSun();
		}

		// Nothing is drawn while it's false, with the sky and the bridge out of sight
		let looping = true;

		function resize() {
			const { clientWidth: w, clientHeight: h } = host;
			if (!w || !h) return;
			const top = pane ? pane.getBoundingClientRect().top : -window.scrollY;
			above = Math.min(800, Math.max(0, host.getBoundingClientRect().top - top));
			renderer.setSize(w, h + above);
			canvas.style.top = `${-above}px`;
			heaven.style.top = `${-above}px`;
			const box = host.getBoundingClientRect();
			const { left } = box;
			const across = document.documentElement.clientWidth;
			heaven.style.left = depths.style.left = `${-left}px`;
			line = views.resize({ w, h, left, above, across });
			const ratio = Math.min(2, window.devicePixelRatio);
			sea.resize(across, h, ratio, left);
			// And down to the foot of the page, the water's colour running on behind everything
			// below the bridge. Measured to the body, which the canvas itself doesn't stretch
			const under = Math.max(0, document.body.getBoundingClientRect().bottom - box.bottom);
			const deep = mist.resize(across, h + above + under, above, h, ratio, above + line);
			depths.style.top = `${deep - above - 1}px`;
			views.deepen(deep);
			placeSun();
			smoke?.measure();
			// Drawn once more after a resize, which clears the canvases, if they aren't being drawn
			// anyway: the sky's reaches down the whole page, so it's in sight with the bridge long gone
			if (!looping) requestAnimationFrame(paint);
		}
		const observer = new ResizeObserver(resize);
		observer.observe(host);
		observer.observe(header ?? host);
		if (pane) observer.observe(pane);
		// The window, which the sky's canvas spans, can widen without the page past its widest
		observer.observe(document.documentElement);
		// And the page can grow longer, holidays gone by shown, without the scene changing
		observer.observe(document.body);
		document.fonts?.ready.then(resize);
		resize();
		light();
		// The time of day picked, or put back to now: lit at once, quickly while it's dragged,
		// and how fast it's going by, in minutes a second, for the traffic
		let lapse = 1;
		let pace = 0;
		let sped = 0;
		let lastMinutes = minutesOf(now());
		function follow() {
			const at = performance.now();
			const m = minutesOf(now());
			const by = Math.abs(((m - lastMinutes + 2160) % 1440) - 720);
			if (dragged() && at > sped) pace = (by * 1000) / Math.max(16, at - sped);
			[lastMinutes, sped] = [m, at];
			light();
		}
		live = { input, light, follow };

		let frame = 0;
		let previous = performance.now();
		let lit = previous;
		let clock = 0;
		let drawn = false;
		function paint() {
			sea.draw(clock, palette.lamps);
			mist.draw();
			renderer.render(scene, views.tall);
		}
		function loop(now: number) {
			frame = requestAnimationFrame(loop);
			const dt = Math.min(0.1, (now - previous) / 1000);
			previous = now;
			if (now - lit > 60_000) {
				light();
				lit = now;
			}

			// Sped up, like a time lapse, while the sun's dragged round the sky: as fast as the
			// time of day's going by, up to sixteen times, and easing back once it stops
			const hurry = dragged() && now - sped < 150 ? 1 + Math.min(15, pace / 6) : 1;
			lapse += (hurry - lapse) * (1 - Math.exp(-dt * 6));
			// With reduced motion the traffic holds still
			if (!reducedMotion) clock += dt * lapse;
			traffic.update(clock, reducedMotion ? 0 : dt);
			if (reducedMotion) shouts.clear();
			else shouts.update(dt);
			effects.update(dt);
			vehicles.update(dt, now / 1000);
			smoke?.settle(dt);
			flag?.flutter(dt);
			bridge.update(clock, palette.lamps, vehicles.sinceGoal(), reducedMotion);
			if (!reducedMotion) heavens.twinkle();
			paint();
			if (!drawn) {
				drawn = true;
				shown = true;
				onready?.();
			}
		}
		frame = requestAnimationFrame(loop);

		// Nothing is drawn while the sky and the bridge are scrolled out of sight, to spare the
		// battery; it picks up where it left off, without a jump, when they're back
		const sight = new IntersectionObserver(([entry]) => {
			cancelAnimationFrame(frame);
			looping = !!entry?.isIntersecting;
			if (!looping) return;
			previous = performance.now();
			frame = requestAnimationFrame(loop);
		});
		sight.observe(pane ?? host);

		return () => {
			cancelAnimationFrame(frame);
			live = undefined;
			observer.disconnect();
			sight.disconnect();
			input.dispose();
			shouts.dispose();
			renderer.dispose();
			mist.dispose();
			sea.dispose();
			flag?.dispose();
			smoke?.dispose();
		};
	});
</script>

<!-- The time of day picked, or put back to now -->
<svelte:window onskytime={() => live?.follow()} />

<!-- Its label is its own text, shown for a keyboard once it has focus -->
<button
	type="button"
	class={['scene', { shown }]}
	bind:this={host}
	onkeydown={keydown}
	onpointerdown={(event) => live?.input.down(event)}
	onpointermove={(event) => live?.input.move(event)}
	onpointerup={(event) => live?.input.up(event)}
	onpointercancel={(event) => live?.input.up(event)}
>
	<canvas class="heaven" bind:this={heaven}></canvas>
	<canvas class="heaven" bind:this={depths}></canvas>
	<canvas class="bridge" bind:this={canvas}></canvas>
	<span class="label">{m.throw_car()}</span>
</button>

{#if shown && bodies}
	<SkyBodies {...bodies} />
{/if}

<style>
	.scene {
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: inherit;
		/* The page scrolls past the bridge; only a touch on the bridge holds it still, to swipe
		   or drag */
		touch-action: pan-y pinch-zoom;
		-webkit-tap-highlight-color: transparent;
	}

	/* Inside its edges, since the window it's seen through clips anything past them */
	.scene:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: -0.75rem;
		border-radius: var(--radius);
	}

	.scene canvas {
		position: absolute;
		left: 0;
		top: 0;
		display: block;
		/* The page's links stay clickable under the bridge's canvas */
		pointer-events: none;
		/* Most of the way in at once, as the still over the bridge fades out just as fast, so the
		   bridge never dims between the two */
		transition: opacity 0.6s cubic-bezier(0.19, 1, 0.22, 1);
	}

	.scene:not(.shown) canvas {
		opacity: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.scene canvas {
			transition: none;
		}
	}

	/* Out of sight until the scene has keyboard focus, then along its foot */
	.label {
		position: absolute;
		left: 50%;
		bottom: 1.25rem;
		width: max-content;
		max-width: calc(100% - 3rem);
		padding: 0.25rem 0.75rem;
		border-radius: var(--radius);
		background: rgb(4 10 24 / 0.75);
		color: #f3f4f7;
		font-size: 0.875rem;
		line-height: 1.4;
		text-align: center;
		translate: -50% 0;
	}

	.scene:not(:focus-visible) .label {
		clip-path: inset(50%);
		width: 1px;
		height: 1px;
		overflow: hidden;
		white-space: nowrap;
	}

	/* The sky is behind everything on the page: it reaches up behind the title, and drawn over
	   the flag, which isn't lifted like the words are, its mist dimmed it */
	.scene .heaven {
		z-index: -1;
	}

	/* The bridge isn't misted, which hid it on wide screens: it fades into the distance by the
	   scene's fog, and only where it runs off the canvas, at the sides and the foot, is it
	   eased out, so it has no hard edge */
	.scene .bridge {
		mask-image:
			linear-gradient(to right, transparent, #000 6%, #000 94%, transparent),
			linear-gradient(to top, transparent, #000 12%);
		mask-composite: intersect;
	}
</style>
