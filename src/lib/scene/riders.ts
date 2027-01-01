import { shapeOf } from './fleet.js';
import type { Jam } from './jam.js';
import { BIKES, CARS, SPAN, hash } from './layout.js';

// Where motorcycles ride, in metres out from the median: between the lanes, and along the
// shoulder. Lane k + 1, counted from the median, lies between line k and the next
const LINES = [3.9, 7.3, 10.7];
/** The line along the shoulder */
export const SHOULDER = 2;
/** Half a motorcycle's length */
const HALF = 1;
/** How near the side of a car, or the middle of another motorcycle, one can pass */
const BESIDE_CAR = 0.38;
const BESIDE_BIKE = 0.8;
const BRAKE = 9;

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
		away: false,
		/** Knocked over, and not riding: see crashes.ts */
		held: false,
		/** Where it's pulling over on the shoulder, to help */
		stop: null as number | null,
		edge: LINES[SHOULDER]!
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
		return others.every(
			(o) => o === rider || o.line !== line || Math.abs(o.along - rider.along) > 3
		);
	}

	function ride(rider: Rider, place: number, others: Rider[], t: number, dt: number) {
		const lanes = rider.way > 0 ? 0 : 3;
		let limit = rider.top;
		const behind = (room: number, pace: number) =>
			(limit = Math.min(limit, pace + Math.sqrt(2 * BRAKE * Math.max(0, room - 0.3))));

		for (let k = 0; k < 3; k++) {
			const queue = jam.queues[lanes + k]!;
			const first = ahead(queue, rider.along) - 1;
			for (let q = first; q >= 0 && q > first - 3; q--) {
				const n = queue[q]!;
				const off = jam.travelled[n]! - rider.along;
				if (off > 40) break;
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
			}
		}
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
			behind(room, other.pace);
			if (room < 4 && rider.stop === null) rider.weaves = Math.min(rider.weaves, t);
			break;
		}

		const settled = Math.abs(rider.out - LINES[rider.line]!) < 0.1;
		if (settled && t >= rider.weaves) {
			if (!LINES[rider.line + rider.towards]) rider.towards *= -1;
			const queue = jam.queues[lanes + Math.max(rider.line, rider.line + rider.towards)]!;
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
		riders,
		update(t: number) {
			const span = t - last;
			if (span <= 0) return;
			for (let n = 0; n < CARS; n++) {
				speed[n] = Math.min(45, Math.max(0, (jam.travelled[n]! - was[n]!) / span));
				was[n] = jam.travelled[n]!;
			}
			riders.forEach((rider, i) => {
				if (gone(i)) rider.away = true;
				else if (rider.away || rider.along >= SPAN) {
					// Gone off the bridge, the next one along comes in from the end
					rider.away = false;
					rider.along = 0;
				}
			});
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
