import { isHeavy, shapeOf } from './fleet.js';
import type { Jam } from './jam.js';
import { CARS, hash, lanesGoing, roadX } from './layout.js';
import { SHOULDER, type Riders } from './riders.js';

// What happens when, in seconds from the knock
const LANDED = 1.3;
/** And slid to a stop */
const STILL = 1.9;
const UP = 4;
/** The motorcycle stood up, and pushed over to the shoulder */
const PUSHED: [number, number] = [10, 13];
/** The car drives on */
const DRIVES_ON = 14;
/** Everyone's away again */
const OVER = 20;
// How long until the next
const QUIET: [number, number] = [25, 70];
// The stretch of the bridge where one can be made out, on the side nearer the viewer
const SEEN: [number, number] = [-150, 100];
const HELPERS = 3;
/** The lane by the shoulder on that side */
const OUTER = lanesGoing(-1).at(-1)!;

/** Something thrown through the air, or lying on the road, or standing by it */
interface Thrown {
	along: number;
	out: number;
	/** How high off the road, and how far it's tipped over, in radians */
	height: number;
	tip: number;
	turn: number;
}

export interface Crash {
	rider: number;
	car: number;
	way: number;
	/** Seconds since the knock */
	since: number;
	bike: Thrown;
	person: Thrown;
	/** The riders who've pulled over, the first of them on patrol with a flashing light */
	helpers: number[];
	/** Where the knock was, and the middle of the lane it was in */
	from: number;
	lane: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/**
 * Now and then a car by the shoulder catches a motorcycle slipping across in front of it. The
 * rider's thrown, gets up again, and rides off; the car stops with its hazard lights on until
 * the road's clear, and the traffic piles up behind it or cuts around
 */
export function createCrashes(
	jam: Jam,
	{ riders }: Riders,
	stopped: Set<number>,
	gone: { car: (n: number) => boolean; rider: (i: number) => boolean }
) {
	const half = Float32Array.from({ length: CARS }, (_, n) => shapeOf(n).length / 2);
	let current: (Crash & { out: number; lands: number }) | null = null;
	let next = 12;
	let last = 0;

	/** A motorcycle slipping across by the front of a car, in the lane by the shoulder */
	function knock() {
		for (const [i, rider] of riders.entries()) {
			if (rider.away || rider.held || Math.abs(rider.drift) < 0.5) continue;
			const x = roadX(rider.way, rider.along);
			if (rider.way > 0 || x < SEEN[0] || x > SEEN[1]) continue;
			const queue = jam.queues[OUTER]!;
			for (const [q, car] of queue.entries()) {
				if (isHeavy(shapeOf(car))) continue;
				const room = rider.along - jam.travelled[car]! - half[car]!;
				if (room < -0.5 || room > 2.5 || Math.abs(rider.out - Math.abs(jam.across[car]!)) > 1)
					continue;
				begin(i, car, queue[q - 1]);
				return;
			}
		}
	}

	function begin(i: number, car: number, leader: number | undefined) {
		const rider = riders[i]!;
		const front = jam.travelled[car]! + half[car]!;
		// As far as it's thrown, short of the car in front
		const free = leader === undefined ? Infinity : jam.travelled[leader]! - half[leader]! - 1.2;
		const helpers = riders
			.map((other, j) => ({ other, j, behind: rider.along - other.along }))
			.filter(
				({ other, j, behind }) =>
					j !== i &&
					!other.away &&
					other.way === rider.way && // Near enough to get there, and with room to stop
					behind > 6 + other.pace ** 2 / 14 &&
					behind < 90 + other.pace * 5
			)
			// The nearest, and sooner those who needn't cross a lane to get there
			.map(({ other, j, behind }) => ({ j, far: behind + (SHOULDER - other.line) * 30 }))
			.sort((a, b) => a.far - b.far)
			.slice(0, HELPERS)
			.map(({ j }) => j);
		rider.held = true;
		rider.pace = rider.drift = 0;
		stopped.add(car);
		const lands = Math.max(front + 1.5, Math.min(front + 3, free));
		for (const j of helpers) riders[j]!.stop = lands - 3;
		const thrown = { along: rider.along, out: rider.out, height: 0, tip: 0, turn: 0 };
		current = {
			rider: i,
			car,
			way: rider.way,
			since: 0,
			bike: { ...thrown },
			person: { ...thrown },
			// The last to get there is the patrol
			helpers: helpers.reverse(),
			from: rider.along,
			out: rider.out,
			lands,
			lane: Math.abs(jam.across[car]!)
		};
	}

	function end(t: number) {
		if (!current) return;
		const rider = riders[current.rider]!;
		rider.held = false;
		rider.line = SHOULDER;
		rider.weaves = t + 4;
		stopped.delete(current.car);
		for (const j of current.helpers) riders[j]!.stop = null;
		current = null;
		next = t + mix(QUIET[0], QUIET[1], hash(t, 7));
	}

	function play(crash: NonNullable<typeof current>) {
		const { since, bike, person, from, out, lands, lane } = crash;
		const rider = riders[crash.rider]!;
		const edge = rider.edge;
		const fly = Math.min(1, since / LANDED);
		const arc = 4 * fly * (1 - fly);
		// Slowing all the way, along the road too once they've landed
		const slide = 1 - (1 - Math.min(1, since / STILL)) ** 2;
		const spin = 1 - (1 - fly) ** 2;
		const push = mix(0, 1, (since - PUSHED[0]) / (PUSHED[1] - PUSHED[0]));
		const stood = Math.min(1, push * 6);
		// The motorcycle cartwheels, and lies on its side until it's stood up
		bike.along = mix(from, lands, slide);
		bike.out = mix(mix(out, lane, slide), edge, push);
		bike.height = 2.6 * arc + 0.25 * fly * (1 - stood);
		bike.tip = since < PUSHED[0] ? spin * (Math.PI * 2.5) : (Math.PI / 2) * (1 - stood);
		bike.turn = mix(0, 2.2, slide) * (1 - push);
		// Its rider lands beside it, gets up, and helps push it
		const up = mix(0, 1, since - UP);
		const walk = mix(0, 1, (since - UP - 1) / 3);
		person.along = mix(from, lands + 0.6, slide);
		person.out = mix(mix(out, lane + 0.9, slide), edge - 0.5, walk);
		person.height = 3.4 * arc + 0.2 * fly * (1 - up);
		person.tip = (spin * Math.PI * (1 - up)) / 2;
		person.turn = mix(0, 3, slide);
		// Everyone behind rides around it
		rider.along = bike.along;
		rider.out = bike.out;
		if (since > DRIVES_ON) stopped.delete(crash.car);
	}

	return {
		/** The one being cleared up, if there is one */
		current: (): Crash | null => current,
		update(t: number) {
			const dt = t - last;
			last = t;
			if (dt <= 0) return;
			if (!current) {
				if (t > next) knock();
				return;
			}
			current.since += dt;
			// Cut short if either's picked up, or off the road at a quieter time of day
			if (current.since > OVER || gone.car(current.car) || gone.rider(current.rider)) end(t);
			else play(current);
		}
	};
}
