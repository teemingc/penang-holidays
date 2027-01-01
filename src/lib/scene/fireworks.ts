import { hash } from './layout.js';

/**
 * A star of a firework: where it ends up, in metres from the burst, as it slows to a stop;
 * `x` is across the screen, `y` up it and `z` towards the viewer
 */
export interface Star {
	x: number;
	y: number;
	z: number;
	tint: number;
	life: number;
}

/** What a shell does when it goes off: its stars, and any bursts that it sets off in turn */
export interface Burst {
	stars: Star[];
	/** `after` is in seconds, by when its star has got to where it ends up, near enough */
	next?: { after: number; x: number; y: number; stars: Star[] }[];
}

const COLOURS = [0xffd400, 0xffffff, 0x36c5ff, 0xff4d4d, 0xffb020, 0x5dff8a, 0xd07bff];
const pick = <T>(from: T[]) => from[Math.floor(Math.random() * from.length)]!;
const TAU = Math.PI * 2;

// Evenly about a sphere, opening wide
function ball(count: number, radius: number, tint: number, life = 1.6): Star[] {
	return Array.from({ length: count }, () => {
		const u = Math.random() * 2 - 1;
		const a = Math.random() * TAU;
		const r = Math.sqrt(1 - u * u);
		const out = radius * (0.9 + Math.random() * 0.2);
		return {
			x: Math.cos(a) * r * out,
			y: u * out * 0.8 + 2,
			z: Math.sin(a) * r * out,
			tint,
			life: life + Math.random() * 0.7
		};
	});
}

const peony = (): Burst => ({ stars: ball(140, 29, pick(COLOURS)) });

// A small ball with a ring around it, tilted like Saturn's
function ring(): Burst {
	const tilt = Math.random() * Math.PI;
	const stars = ball(50, 11, pick(COLOURS));
	const tint = pick(COLOURS);
	for (let i = 0; i < 80; i++) {
		const a = (i / 80) * TAU;
		const [u, v] = [Math.cos(a) * 32, Math.sin(a) * 10];
		stars.push({
			x: u * Math.cos(tilt) - v * Math.sin(tilt),
			y: u * Math.sin(tilt) + v * Math.cos(tilt),
			z: Math.sin(a) * 30,
			tint,
			life: 1.9
		});
	}
	return { stars };
}

// Gold that hangs in the air and weeps down towards the water, in streaks
function willow(): Burst {
	const stars: Star[] = [];
	for (const { x, y, z } of ball(36, 30, 0)) {
		for (let k = 0; k < 6; k++) {
			const s = 1 - k * 0.09;
			stars.push({ x: x * s, y: (y + 8) * s, z: z * s, tint: 0xffb64a, life: 3.4 - k * 0.25 });
		}
	}
	return { stars };
}

// One sets off the next: arms thrown out all round, and a burst at the end of each, one after
// another round the circle
function chain(): Burst {
	const arms = 7;
	const stars = ball(30, 9, 0xffffff, 0.7);
	const turn = Math.random() * TAU;
	const next = Array.from({ length: arms }, (_, i) => {
		const a = turn + (i / arms) * TAU;
		const [x, y] = [Math.cos(a) * 34, Math.sin(a) * 30];
		for (let k = 0; k < 7; k++) {
			const s = 1 - k * 0.07;
			stars.push({ x: x * s, y: y * s, z: 0, tint: 0xffd9a0, life: 1.1 + i * 0.13 });
		}
		return { after: 0.9 + i * 0.13, x, y, stars: ball(45, 12, COLOURS[i]!, 1) };
	});
	return { stars, next };
}

/** The bunga raya, the national flower: five broad red petals, and a long stamen tipped gold */
export function bungaRaya(): Burst {
	const radius = 40;
	const life = 2.8;
	const stars: Star[] = [];
	for (let petal = 0; petal < 5; petal++) {
		const a = Math.PI / 2 + (petal / 5) * TAU;
		for (let row = 0; row < 11; row++) {
			const s = 0.16 + (row / 10) * 0.84;
			const half = 0.33 * Math.sin(Math.PI * 0.8 * s ** 1.3);
			const across = Math.max(1, Math.round(half * 18));
			for (let k = -across; k <= across; k++) {
				const v = (k / across) * half;
				// The petals' rims are paler, and turn back at the middle of their ends
				const rim = Math.abs(k) === across || row === 10;
				const along = s + (row > 7 ? 0.05 * Math.cos((k / across) * Math.PI) : 0);
				stars.push({
					x: (Math.cos(a) * along - Math.sin(a) * v) * radius,
					y: (Math.sin(a) * along + Math.cos(a) * v) * radius,
					z: 0,
					tint: rim ? 0xff5a6e : 0xe8102a,
					life
				});
			}
		}
	}
	// Off between two of the petals, curving up
	for (let i = 0; i < 16; i++) {
		const s = i / 15;
		const [x, y] = [s * 34, s * 20 + s * s * 10];
		stars.push({ x, y, z: 2, tint: 0xffe9a0, life: life + 0.3 });
		if (i < 9) continue;
		for (const side of [-1, 1]) {
			stars.push({ x: x - side * 2.6, y: y + side * 3.4, z: 2, tint: 0xffc400, life: life + 0.3 });
		}
	}
	return { stars };
}

/** The Jalur Gemilang: fourteen stripes, and a crescent and a star of fourteen points on blue */
export function jalurGemilang(): Burst {
	const [width, height] = [116, 58];
	const stripe = height / 14;
	const stars: Star[] = [];
	const add = (x: number, y: number, tint: number) =>
		// Waving a little, as if in the wind
		stars.push({
			x: x - width / 2,
			y: height / 2 - y + Math.sin((x / width) * TAU) * 2.2,
			z: 0,
			tint,
			life: 3.2 + hash(x, y) * 0.3
		});
	const gold = 0xffd000;
	// The crescent, open towards the star: between the edges of two circles
	const moon = { x: 20, y: stripe * 4, r: 12.5 };
	const bite = { x: 24, y: stripe * 4, r: 10.5 };
	const sun = { x: 36, y: stripe * 4, r: 9.5 };
	const inside = (c: typeof moon, x: number, y: number, more = 0) =>
		Math.hypot(x - c.x, y - c.y) < c.r + more;
	const canton = width / 2;
	for (let row = 0; row < 14; row++) {
		const y = (row + 0.5) * stripe;
		for (let x = 1; x < width; x += 2.6) {
			if (x > canton || row >= 8) add(x, y, row % 2 ? 0xffffff : 0xff1a24);
		}
	}
	for (let y = 1.4; y < stripe * 8; y += 2.8) {
		for (let x = 1; x < canton; x += 2.8) {
			const emblem = (inside(moon, x, y, 1.5) && !inside(bite, x, y, -1.5)) || inside(sun, x, y, 1);
			if (!emblem) add(x, y, 0x1238ff);
		}
	}
	for (let y = moon.y - moon.r; y <= moon.y + moon.r; y += 1.7) {
		for (let x = moon.x - moon.r; x <= moon.x + moon.r; x += 1.7) {
			if (inside(moon, x, y) && !inside(bite, x, y)) add(x, y, gold);
		}
	}
	for (let point = 0; point < 14; point++) {
		const a = (point / 14) * TAU;
		for (const s of [0.3, 0.55, 0.78, 1]) {
			add(sun.x + Math.cos(a) * sun.r * s, sun.y + Math.sin(a) * sun.r * s, gold);
		}
	}
	return { stars };
}

const PATTERNS = [peony, peony, ring, willow, chain];
/** Any of the everyday ones */
export const anyBurst = () => pick(PATTERNS)();
