import { shapeOf } from './fleet.js';
import type { Jam } from './jam.js';
import { BIKES, CARS, SPAN, hash, lanesGoing } from './layout.js';

// Where motorcycles ride, in metres out from the median: between the lanes, and along the
// shoulder. Lane k + 1, counted from the median, lies between line k and the next
const LINES = [3.9, 7.3, 10.7];
const [EAST, WEST] = [lanesGoing(1), lanesGoing(-1)];
/** The line along the shoulder */
export const SHOULDER = 2;
/** And how far out from the median that is */
export const EDGE = LINES[SHOULDER]!;
/** Half a motorcycle's length */
const HALF = 1;
/** How near the side of a car, or the middle of another motorcycle, one can pass */
const BESIDE_CAR = 0.38;
const BESIDE_BIKE = 0.8;
const BRAKE = 9;
/** How far on the last one has gone, at least and at most, when the next comes in behind it */
const ENTRY = [6, 22] as const;

/**
 * The motorcycles, filtering past the jam between the lanes and weaving from one gap to the
 * next: each slows beside the lane it wants to cross, waits for a space between two cars, and
 * slips through it
 */
export function createRiders(jam: Jam, gone: (i: number) => boolean) {
	const half = Float32Array.from({ length: CARS }, (_, n) => shapeOf(n).length / 2);
	const side = Float32Array.from({ length: CARS }, (_, n) => shapeOf(n).width / 2);
	const riders = Array.from({ length: BIKES }, (_, i) => ({
		way: i % 2 ? 1 : -1,
		/** How far along its way, and out from the median; how fast each is changing */
		along: (i * 2963) % SPAN,
		out: LINES[i % 3]!,
		pace: 0,
		drift: 0,
		line: i % 3,
		top: 17 + hash(i, 1) * 8,
		/** How much faster than the cars beside it it dares to go */
		nerve: 5 + hash(i, 2) * 6,
		/** When it next wants to weave, and which way */
		weaves: hash(i, 3) * 8,
		towards: i % 2 ? 1 : -1,
		/** Off the bridge, or waiting to come back onto it */
		away: false,
		/** Knocked over, and not riding: see crashes.ts */
		held: false,
		/** Where it's pulling over on the shoulder, to help */
		stop: null as number | null
	}));
	// How fast each car is really going: the jam's own pace is nothing for one keeping its place
	const speed = new Float32Array(CARS);
	const was = jam.travelled.slice();
	type Rider = (typeof riders)[number];
	let last = 0;

	/** How many cars in a queue are ahead of `along`, or level with it */
	function ahead(queue: number[], along: number) {
		let lo = 0;
		let hi = queue.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (jam.travelled[queue[mid]!]! >= along) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}

	// Room to slip between two cars in a lane, and for it on the far side
	function clear(rider: Rider, queue: number[], line: number, others: Rider[]) {
		const i = ahead(queue, rider.along);
		const before = queue[i - 1];
		const after = queue[i];
		if (before !== undefined) {
			const room = jam.travelled[before]! - half[before]! - rider.along - HALF;
			const closing = Math.max(0, rider.pace - speed[before]!);
			if (room < 0.4 + closing ** 2 / (2 * BRAKE)) return false;
		}
		// Further ahead of the one behind, the faster it's coming
		if (after !== undefined) {
			const room = rider.along - jam.travelled[after]! - half[after]! - HALF;
			if (room < 0.7 + 1.5 * Math.max(0, speed[after]! - rider.pace)) return false;
		}
		// And from the other motorcycles on the far side, with time for the faster one to slow
		return others.every((o) => {
			if (o === rider || o.line !== line) return true;
			const off = o.along - rider.along;
			const closing = Math.max(0, off > 0 ? rider.pace - o.pace : o.pace - rider.pace);
			return Math.abs(off) > 3 + closing ** 2 / (2 * BRAKE);
		});
	}

	function ride(rider: Rider, place: number, others: Rider[], t: number, dt: number) {
		const lanes = rider.way > 0 ? EAST : WEST;
		let limit = rider.top;
		const behind = (room: number, pace: number) =>
			(limit = Math.min(limit, pace + Math.sqrt(2 * BRAKE * Math.max(0, room - 0.3))));

		const heed = (n: number) => {
			const off = jam.travelled[n]! - rider.along;
			if (off < 0 || off > 40) return;
			// In the way all the time it's slipping across
			const across = Math.abs(jam.across[n]!);
			const to = LINES[rider.line]!;
			const beside = Math.max(
				0,
				Math.min(rider.out, to) - across,
				across - Math.max(rider.out, to)
			);
			if (beside < side[n]! + BESIDE_CAR) behind(off - half[n]! - HALF, speed[n]!);
			else if (beside < 2.5)
				limit = Math.min(limit, speed[n]! + (rider.stop === null ? rider.nerve : 12));
		};
		for (const l of lanes) {
			const queue = jam.queues[l]!;
			const first = ahead(queue, rider.along) - 1;
			for (let q = first; q >= 0 && q > first - 3; q--) heed(queue[q]!);
		}
		// Only ever on the side the crashes are
		if (rider.way < 0) jam.aside.forEach(heed);
		// Making for the shoulder, and stopping there
		if (rider.stop !== null) {
			// Slowing, but still moving until it's across
			behind(rider.stop - rider.along, rider.line === SHOULDER ? 0 : 6);
			rider.towards = 1;
			rider.weaves = rider.line === SHOULDER ? t + 1 : Math.min(rider.weaves, t);
		}
		// Stuck behind a slower one, it's time to weave
		for (let p = place - 1; p >= 0 && others[p]!.along - rider.along < 25; p--) {
			const other = others[p]!;
			if (Math.abs(other.out - rider.out) > BESIDE_BIKE) continue;
			const room = other.along - rider.along - 2 * HALF;
			behind(room - 1, other.pace);
			// Too close, it drops back
			if (room < 1) limit = Math.min(limit, Math.max(0, other.pace - 1.5));
			if (room < 4 && rider.stop === null) rider.weaves = Math.min(rider.weaves, t);
			break;
		}

		const settled = Math.abs(rider.out - LINES[rider.line]!) < 0.1;
		if (settled && t >= rider.weaves) {
			if (!LINES[rider.line + rider.towards]) rider.towards *= -1;
			const queue = jam.queues[lanes[Math.max(rider.line, rider.line + rider.towards)]!]!;
			const beside = queue[ahead(queue, rider.along) - 1];
			if (beside !== undefined && jam.travelled[beside]! - rider.along < 40)
				limit = Math.min(limit, speed[beside]! + 2);
			const waited = t - rider.weaves > 6;
			if (waited || clear(rider, queue, rider.line + rider.towards, others)) {
				if (!waited) rider.line += rider.towards;
				rider.weaves = t + 2 + hash(rider.along, t) * 7;
				if (hash(t, rider.along) < 0.5) rider.towards *= -1;
			}
		}

		rider.pace = Math.max(
			0,
			Math.max(rider.pace - BRAKE * dt, Math.min(rider.pace + 5 * dt, limit))
		);
		rider.along += rider.pace * dt;
		const left = LINES[rider.line]! - rider.out;
		const swing = Math.min(Math.abs(left) * 4, 3, 1 + 0.8 * rider.pace);
		rider.drift = Math.sign(left) * swing;
		rider.out += rider.drift * dt;
	}

	return {
		/** Where each is and what it's doing, only changed here */
		riders: riders as readonly Readonly<Rider>[],
		/** Knocks one over, to be moved by `carry` until it can `recover` */
		knockOver(i: number) {
			Object.assign(riders[i]!, { held: true, pace: 0, drift: 0 });
		},
		/** Where one that's knocked over has got to, for the others to ride around */
		carry(i: number, along: number, out: number) {
			Object.assign(riders[i]!, { along, out });
		},
		/** Back to riding, from the shoulder, at t */
		recover(i: number, t: number) {
			Object.assign(riders[i]!, { held: false, line: SHOULDER, weaves: t + 4 });
		},
		/** Has one make for the shoulder and stop at `along`, or with null, ride on */
		pullOver(i: number, along: number | null) {
			riders[i]!.stop = along;
		},
		update(t: number) {
			const span = t - last;
			if (span <= 0) return;
			for (let n = 0; n < CARS; n++) {
				speed[n] = Math.min(45, Math.max(0, (jam.travelled[n]! - was[n]!) / span));
				was[n] = jam.travelled[n]!;
			}
			riders.forEach((rider, i) => {
				if (gone(i) || rider.along >= SPAN) rider.away = true;
			});
			// Off the bridge, they come back in from the end, a few at a time as there's room. All
			// at once, as when it goes from night to day, they'd be inside one another
			const entries = [-1, 1].flatMap((way) => LINES.map((_, line) => ({ way, line })));
			for (const { way, line } of entries) {
				const next = riders.findIndex((rider, i) => rider.away && rider.way === way && !gone(i));
				if (next < 0) continue;
				const room = ENTRY[0] + hash(next, last) * (ENTRY[1] - ENTRY[0]);
				const near = (o: Rider) =>
					o.way === way && !o.away && o.along < room && Math.abs(o.out - LINES[line]!) < 2;
				if (riders.some(near)) continue;
				const rider = riders[next]!;
				Object.assign(rider, { away: false, along: 0, line, out: LINES[line]!, pace: 8 });
			}
			// In short steps, however fast the day is going by
			const steps = Math.ceil(span / 0.05);
			for (let s = 1; s <= steps; s++) {
				for (const way of [1, -1]) {
					const others = riders
						.filter((rider) => rider.way === way && !rider.away)
						.sort((a, b) => b.along - a.along);
					others.forEach(
						(rider, place) =>
							rider.held || ride(rider, place, others, last + (span * s) / steps, span / steps)
					);
				}
			}
			last = t;
		}
	};
}

export type Riders = ReturnType<typeof createRiders>;
