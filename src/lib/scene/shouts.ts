import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url';
import * as THREE from 'three';
import { seeded } from './layout.js';
import { acrossScreen } from './screen.js';
import type { Traffic } from './traffic.js';

// What's heard on the bridge, lettered as in a comic: horns, drivers with something to say to
// whoever cut in, and a crash
const HORNS = ['HOOONK!', 'BEEEEP!', 'HONK HONK!', 'PON PON!'];
const CURSES = ['@#$%!', 'WOI!', 'ALAMAK!', 'AIYOH!', '&*@#!!', 'HOI!'];
const BANG = 'BANG!';
type Kind = 'horn' | 'curse' | 'bang';

// Each is drawn a few times over, a little differently, and flicked between, as if by hand
const FRAMES = 3;
const WIDTH = 384;
const HEIGHT = 240;
/** Drawings a second: fewer than the traffic's, like the film's characters */
const RATE = 12;
// How big each drawing is as one pops up, then it holds at the last. A crash makes the most of it
const POP = [0.8, 1.15, 0.97, 1];
const BANG_POP = [0.35, 1.3, 0.9, 1.08, 1];
const LASTS = { horn: 1.3, curse: 1.7, bang: 1.8 };
/** At most this many at once */
const MOST = 4;
// Seconds between them: now and then, so each is a surprise, and a flurry just after a crash
const QUIET: [number, number] = [10, 25];
const FLURRY: [number, number] = [0.7, 1.6];
const FLURRY_OF = 4;

const INK = '#14101c';
const COLOURS: Record<Kind, [burst: string, dots: string, letters: string][]> = {
	horn: [
		['#ffe11a', '#ff9d00', '#ffffff'],
		['#19d3f3', '#0a7fe0', '#fff24a']
	],
	curse: [
		['#ff2e88', '#b3006b', '#ffffff'],
		['#7a3cff', '#3d12b0', '#fff24a']
	],
	bang: [['#ff3b1f', '#ffd21a', '#ffffff']]
};

/** One word, all its frames one above another */
function letter(word: string, kind: Kind, index: number) {
	const canvas = document.createElement('canvas');
	canvas.width = WIDTH;
	canvas.height = HEIGHT * FRAMES;
	const ctx = canvas.getContext('2d')!;
	const [fill, dots, face] = COLOURS[kind][index % COLOURS[kind].length]!;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	for (let frame = 0; frame < FRAMES; frame++) {
		const random = seeded(index * 10 + frame + 1);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, frame * HEIGHT, WIDTH, HEIGHT);
		ctx.clip();
		ctx.translate(WIDTH / 2, (frame + 0.5) * HEIGHT);

		// The burst, spikier the louder
		const spikes = kind === 'curse' ? 13 : 17;
		const burst = new Path2D();
		for (let i = 0; i < spikes * 2; i++) {
			const a = (i / spikes) * Math.PI;
			const r = i % 2 ? 0.66 + random() * 0.05 : 0.84 + random() * 0.14;
			burst.lineTo(Math.cos(a) * r * (WIDTH / 2 - 10), Math.sin(a) * r * (HEIGHT / 2 - 10));
		}
		burst.closePath();
		// The inks a little out of line, as in a cheaply printed comic
		for (const [ink, by] of [
			['#00e5ff', -7],
			['#ff1f8f', 7]
		] as const) {
			ctx.save();
			ctx.translate(by, by * 0.5 + random() * 2);
			ctx.fillStyle = ink;
			ctx.fill(burst);
			ctx.restore();
		}
		ctx.fillStyle = fill;
		ctx.fill(burst);
		// Printed dots, bigger towards the foot
		ctx.save();
		ctx.clip(burst);
		ctx.fillStyle = dots;
		for (let row = 0, y = -HEIGHT / 2; y < HEIGHT / 2; y += 9, row++) {
			const r = 5.5 * (y / HEIGHT + 0.5);
			ctx.beginPath();
			for (let x = -WIDTH / 2 + (row % 2) * 6; x < WIDTH / 2; x += 12) {
				ctx.moveTo(x + r, y);
				ctx.arc(x, y, r, 0, 7);
			}
			ctx.fill();
		}
		ctx.restore();
		ctx.strokeStyle = INK;
		ctx.lineWidth = 7;
		ctx.stroke(burst);

		// The letters, each at its own tilt, as wide as the burst has room for
		ctx.font = '100px Bangers';
		const widths = [...word].map((c) => ctx.measureText(c).width + 3);
		const wide = widths.reduce((sum, w) => sum + w, 0);
		const size = Math.min(1.25, (WIDTH * 0.72) / wide);
		ctx.rotate(-0.07);
		ctx.scale(size, size);
		let x = -wide / 2;
		const places = [...word].map((c, i) => {
			const place = { c, x: x + widths[i]! / 2, y: (random() - 0.5) * 12, a: random() - 0.5 };
			x += widths[i]!;
			return place;
		});
		const layers: ((c: string) => void)[] = [
			(c) => {
				ctx.strokeStyle = ctx.fillStyle = INK;
				ctx.lineWidth = 20;
				ctx.strokeText(c, 3, 5);
			},
			(c) => {
				ctx.fillStyle = '#00e5ff';
				ctx.fillText(c, -4, 0);
				ctx.fillStyle = '#ff1f8f';
				ctx.fillText(c, 4, 2);
			},
			(c) => {
				ctx.fillStyle = face;
				ctx.fillText(c, 0, 0);
			}
		];
		// All the outlines first, so none covers the letter before it
		for (const draw of layers) {
			for (const { c, x, y, a } of places) {
				ctx.save();
				ctx.translate(x, y);
				ctx.rotate(a * 0.25);
				draw(c);
				ctx.restore();
			}
		}
		ctx.restore();
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.repeat.y = 1 / FRAMES;
	return texture;
}

interface Shout {
	sprite: THREE.Sprite;
	word: string;
	kind: Kind;
	/** The vehicle it comes from */
	from: number;
	since: number;
	tilt: number;
}

/** How wide one is, in CSS pixels, on a scene `w` wide */
const widthOf = (kind: Kind, w: number) =>
	kind === 'bang' ? Math.min(210, Math.max(130, w * 0.2)) : Math.min(125, Math.max(84, w * 0.12));

const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);

/** Words that burst out of the traffic, like those in a comic, and are gone again */
export function createShouts(
	scene: THREE.Scene,
	camera: THREE.PerspectiveCamera,
	host: HTMLElement,
	traffic: Traffic
) {
	const shouts: Shout[] = [];
	const textures = new Map<string, THREE.Texture>();
	const font = new FontFace('Bangers', `url(${bangers})`);
	let ready = false;
	let wait = 3;
	let crashed = false;
	// How many more there are in the flurry
	let flurry = 0;
	font.load().then(
		() => {
			document.fonts.add(font);
			ready = true;
		},
		// No lettering without it
		() => {}
	);

	const at = new THREE.Vector3();
	const other = new THREE.Vector3();
	const place = (from: number, to: THREE.Vector3) => to.fromArray(traffic.spots, from * 3);
	/** How far across the scene a vehicle is, in CSS pixels */
	const across = (from: number) =>
		acrossScreen(place(from, other).project(camera).x, host.clientWidth);

	function shout(kind: Kind, from: number) {
		const words = kind === 'horn' ? HORNS : kind === 'curse' ? CURSES : [BANG];
		const free = words.filter((word) => !shouts.some((one) => one.word === word));
		const word = free[Math.floor(Math.random() * free.length)];
		if (!word) return;
		let map = textures.get(word);
		if (!map) textures.set(word, (map = letter(word, kind, words.indexOf(word))));
		const sprite = new THREE.Sprite(
			// In front of everything, and as bright at night as by day
			new THREE.SpriteMaterial({ map, depthTest: false, fog: false, toneMapped: false })
		);
		sprite.center.set(0.5, 0);
		sprite.renderOrder = 10;
		scene.add(sprite);
		shouts.push({ sprite, word, kind, from, since: 0, tilt: (Math.random() - 0.5) * 0.35 });
	}

	function drop(one: Shout) {
		scene.remove(one.sprite);
		one.sprite.material.dispose();
		shouts.splice(shouts.indexOf(one), 1);
	}

	function clear() {
		for (const one of [...shouts]) drop(one);
	}

	return {
		clear,
		/** `dt` seconds on, however fast the time of day's going by */
		update(dt: number) {
			if (!ready) return;
			const crash = traffic.crash();
			if (crash && !crashed) {
				// On its own
				clear();
				shout('bang', crash.cars[0]!);
				flurry = FLURRY_OF;
				wait = between(FLURRY);
			}
			crashed = !!crash;

			wait -= dt;
			if (wait < 0 && shouts.length < MOST) {
				// In sight, and not on top of another
				const from = traffic.annoyed().filter((n) => {
					const x = across(n);
					return (
						x > 0 &&
						x < host.clientWidth &&
						shouts.every(
							(one) => Math.abs(across(one.from) - x) > widthOf(one.kind, host.clientWidth) * 0.9
						)
					);
				});
				if (from.length) {
					shout(
						Math.random() < (crash ? 0.5 : 0.35) ? 'curse' : 'horn',
						from[Math.floor(Math.random() * from.length)]!
					);
					flurry = crash ? Math.max(0, flurry - 1) : 0;
					wait = between(flurry ? FLURRY : QUIET);
				}
			}

			const { clientWidth: w, clientHeight: h } = host;
			const lens = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h;
			for (const one of [...shouts]) {
				one.since += dt;
				place(one.from, at);
				// Over, or whoever it was has been picked up or gone home
				if (one.since > LASTS[one.kind] || at.y < 0 || traffic.taken.has(one.from)) {
					drop(one);
					continue;
				}
				const step = Math.floor(one.since * RATE);
				const left = Math.floor((LASTS[one.kind] - one.since) * RATE);
				const big = ((one.kind === 'bang' ? BANG_POP : POP)[step] ?? 1) * (left < 1 ? 0.6 : 1);
				const wide = widthOf(one.kind, w);
				const { sprite } = one;
				// Over whoever it's from, but inside the edges of the scene, where it fades out
				const x = across(one.from);
				const edge = w * 0.05 + wide / 2;
				sprite.center.x = 0.5 + (x - Math.min(w - edge, Math.max(edge, x))) / wide;
				sprite.position.copy(at);
				sprite.position.y += 3;
				// As many pixels wide however far off it is
				const depth = other.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse).z;
				const size = wide * big * lens * -depth;
				sprite.scale.set(size, (size * HEIGHT) / WIDTH, 1);
				// Every other drawing, or it's too busy to read
				const frame = Math.floor(step / 2) % FRAMES;
				sprite.material.map!.offset.y = frame / FRAMES;
				sprite.material.rotation = one.tilt + [0, 0.05, -0.04][frame]!;
			}
		},
		dispose() {
			clear();
			for (const texture of textures.values()) texture.dispose();
			document.fonts.delete(font);
		}
	};
}
