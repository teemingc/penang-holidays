import { isHeavy, shapeOf } from './fleet.js';
import type { Jam } from './jam.js';
import { CARS, LANES, hash, lanesGoing, roadX } from './layout.js';
import { EDGE, SHOULDER, type Riders } from './riders.js';

// What happens when, in seconds from the knock
const LANDED = 1.3;
/** And slid to a stop */
const STILL = 1.9;
const UP = 4;
/** The motorcycle stood up, and pushed over to the shoulder */
const PUSHED: [number, number] = [10, 13];
/** Everyone's away again, this long after the cars drive on */
const AWAY = 6;
// How long until the next
const QUIET: [number, number] = [25, 70];
/** How long to hold out for the kind that's wanted next, before any will do */
const PATIENCE = 15;
// The stretch of the bridge where one can be made out, on the side nearer the viewer
const SEEN: [number, number] = [-150, 100];
const HELPERS = 3;
const NEARER = lanesGoing(-1);
/** The lane by the shoulder on that side */
const OUTER = NEARER.at(-1)!;
// Someone not looking: going at least this fast, and speeding up to it, while the one in front
// brakes, both in units a second, and then how hard the two of them slow down together
const CARELESS = 7;
const SPEEDS_UP = 12;
const BRAKES = 10;
// Able to drive, they're off to the shoulder this long after, at a crawl: how far out from the
// median they stop there, and how far out they get for each metre along
const MOVES_OVER = 4;
const CRAWL = 3;
const ASIDE = 10.75;
const TURNS = 0.22;
/** How much longer they're there than they'd be in the road */
const LINGER = 10;

/** Something thrown through the air, or lying on the road, or standing by it */
interface Thrown {
	along: number;
	out: number;
	/** How high off the road, and how far it's tipped over, in radians */
	height: number;
	tip: number;
	turn: number;
}

/** A motorcycle knocked over, and its rider */
interface Spill {
	rider: number;
	bike: Thrown;
	person: Thrown;
	out: number;
	lands: number;
}

export interface Crash {
	/** The cars in it, the one at the back first: the traffic's stuck behind that one */
	cars: number[];
	way: number;
	/** Seconds since the knock */
	since: number;
	spill: Spill | null;
	/** The riders who've pulled over, the first of them on patrol with a flashing light */
	helpers: number[];
	/** Where the knock was, and how far out from the median */
	from: number;
	lane: number;
	/** How thick the smoke is, and how fierce the fire, from 0 to 1 */
	smoke: number;
	fire: number;
}

/** What comes off it, how long for, and when the cars can drive on */
const DAMAGE = {
	none: { smokes: 0, burns: 0, clear: 14 },
	smoke: { smokes: 11, burns: 0, clear: 15 },
	fire: { smokes: 21, burns: 16, clear: 25 }
};
type Damage = keyof typeof DAMAGE;

type Kind = 'motorcycle' | 'car' | 'heavy';
const KINDS: Kind[] = ['motorcycle', 'car', 'heavy'];

const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/**
 * Now and then a car by the shoulder catches a motorcycle slipping across in front of it, or
 * someone runs into the back of whoever's ahead, lorries and buses too. A rider's thrown, gets
 * up again, and rides off; the cars stop with their hazard lights on, smoking or on fire if it
 * was a bad one, until the road's clear, and the traffic piles up behind or cuts around. From
 * the lane by the shoulder, cars that still go pull over onto it, out of the way
 */
export function createCrashes(
	jam: Jam,
	riding: Riders,
	stopped: Set<number>,
	gone: { car: (n: number) => boolean; rider: (i: number) => boolean }
) {
	const { riders } = riding;
	const half = Float32Array.from({ length: CARS }, (_, n) => shapeOf(n).length / 2);
	// `over` while they're pulling over, or have
	let current: (Crash & { damage: Damage; over: boolean }) | null = null;
	// About to happen: one car bearing down on another, and how fast each is going
	let closing: { car: number; hit: number; speed: number; ahead: number; lane: number } | null =
		null;
	// After it: how fast the two are still sliding
	let sliding = 0;
	let next = 12;
	let wanted: Kind = 'motorcycle';
	let where = OUTER;
	let last = 0;
	// Where the cars were a moment ago: the jam's own pace is nothing for one keeping its place
	const was = jam.travelled.slice();

	const seen = (along: number) => {
		const x = roadX(-1, along);
		return x > SEEN[0] && x < SEEN[1];
	};

	const speed = (n: number, dt: number) => Math.max(0, (jam.travelled[n]! - was[n]!) / dt);

	/** A motorcycle slipping across by the front of a car, in the lane by the shoulder */
	function knock(t: number) {
		for (const [i, rider] of riders.entries()) {
			if (rider.away || rider.held || Math.abs(rider.drift) < 0.5) continue;
			if (rider.way > 0 || !seen(rider.along)) continue;
			const queue = jam.queues[OUTER]!;
			for (const [q, car] of queue.entries()) {
				if (isHeavy(shapeOf(car))) continue;
				const room = rider.along - jam.travelled[car]! - half[car]!;
				if (room < -0.5 || room > 2.5 || Math.abs(rider.out - Math.abs(jam.across[car]!)) > 1)
					continue;
				spill(i, car, queue[q - 1], t);
				return;
			}
		}
	}

	function spill(i: number, car: number, leader: number | undefined, t: number) {
		const rider = riders[i]!;
		const front = jam.travelled[car]! + half[car]!;
		// As far as it's thrown, short of the car in front
		const free = leader === undefined ? Infinity : jam.travelled[leader]! - half[leader]! - 1.2;
		const lands = Math.max(front + 1.5, Math.min(front + 3, free));
		const thrown = { along: rider.along, out: rider.out, height: 0, tip: 0, turn: 0 };
		riding.knockOver(i);
		stopped.add(car);
		jam.carry(car, jam.travelled[car]!, 0);
		begin({
			cars: [car],
			from: rider.along,
			lane: Math.abs(jam.across[car]!),
			helpers: call(rider.along, lands - 3, i),
			spill: { rider: i, bike: { ...thrown }, person: { ...thrown }, out: rider.out, lands },
			damage: hash(t, 31) < 0.35 ? 'smoke' : 'none',
			over: false
		});
	}

	/** One car close behind another in its lane, one of them a lorry or a bus if `heavy` */
	function shunt(heavy: boolean, t: number, dt: number) {
		const found: { car: number; hit: number; lane: number }[] = [];
		for (const l of NEARER) {
			const queue = jam.queues[l]!;
			for (let q = 1; q < queue.length; q++) {
				const [hit, car] = [queue[q - 1]!, queue[q]!];
				const room = jam.travelled[hit]! - half[hit]! - jam.travelled[car]! - half[car]!;
				const front = jam.travelled[car]! + half[car]!;
				if (room < 0.5 || room > 12 || !seen(front)) continue;
				if (heavy !== (isHeavy(shapeOf(car)) || isHeavy(shapeOf(hit)))) continue;
				// Neither of them part way into another lane, nor a motorcycle between them
				if ([car, hit].some((n) => Math.abs(jam.across[n]! - LANES[l]!.z) > 0.3)) continue;
				const between = riders.some(
					(rider) =>
						rider.way < 0 &&
						!rider.away &&
						rider.along > front - 1 &&
						rider.along < front + room + 1 &&
						Math.abs(rider.out - Math.abs(LANES[l]!.z)) < 1.5
				);
				if (between) continue;
				found.push({ car, hit, lane: l });
			}
		}
		// Anywhere along the lane that's wanted, or if there's nobody in it, any other
		const there = found.filter(({ lane }) => lane === where);
		const from = there.length ? there : found;
		const pair = from[Math.floor(hash(t, 33) * from.length)];
		if (!pair) return;
		closing = { ...pair, speed: speed(pair.car, dt), ahead: speed(pair.hit, dt) };
		stopped.add(pair.car).add(pair.hit);
	}

	/** As far as the one in front can go without running into the next */
	function limit(hit: number, lane: number) {
		const queue = jam.queues[lane]!;
		const leader = queue[queue.indexOf(hit) - 1];
		if (leader === undefined) return Infinity;
		return Math.max(jam.travelled[hit]!, jam.travelled[leader]! - half[leader]! - half[hit]! - 1);
	}

	function close(t: number, dt: number) {
		const { car, hit, lane } = closing!;
		closing!.speed = Math.max(closing!.speed, Math.min(CARELESS, closing!.speed + SPEEDS_UP * dt));
		closing!.ahead = Math.max(0, closing!.ahead - BRAKES * dt);
		const to = Math.min(limit(hit, lane), jam.travelled[hit]! + closing!.ahead * dt);
		jam.carry(hit, to, closing!.ahead);
		const touch = to - half[hit]! - half[car]!;
		const along = jam.travelled[car]! + closing!.speed * dt;
		jam.carry(car, Math.min(along, touch), closing!.speed);
		if (along < touch) return;
		// On together from there, the heavier of the two deciding how fast
		const [a, b] = [half[car]!, half[hit]!];
		sliding = (closing!.speed * a + closing!.ahead * b) / (a + b);
		closing = null;
		const from = touch + a;
		const bad = hash(t, 32);
		const damage = bad < 0.35 ? 'fire' : bad < 0.8 ? 'smoke' : 'none';
		// Nothing as wide as a lorry fits on the shoulder
		const over =
			lane === OUTER && damage !== 'fire' && ![car, hit].some((n) => isHeavy(shapeOf(n)));
		begin({
			cars: [car, hit],
			from,
			lane: Math.abs(jam.across[car]!),
			// Behind them both, if they're pulling over there
			helpers: call(from, over ? from - 2 * a - 8 : from - 3),
			spill: null,
			damage,
			over
		});
	}

	function slide(dt: number) {
		if (!current || !sliding) return;
		const [car, hit] = current.cars as [number, number];
		sliding = Math.max(0, sliding - BRAKES * dt);
		const lane = jam.queues.findIndex((queue) => queue.includes(hit));
		const to = Math.min(limit(hit, lane), jam.travelled[hit]! + sliding * dt);
		const by = to - jam.travelled[hit]!;
		if (by < sliding * dt) sliding = 0;
		jam.carry(hit, to, sliding);
		jam.carry(car, jam.travelled[car]! + by, sliding);
	}

	/** Crawls over onto the shoulder, the one in front first */
	function pullOver(crash: NonNullable<typeof current>, dt: number) {
		if (sliding || crash.since < MOVES_OVER) return;
		const [car, hit] = [crash.cars[0]!, crash.cars.at(-1)!];
		const out = (n: number) => Math.abs(jam.across[n]!);
		if (!jam.aside.size) {
			// Not onto anyone riding by, or too close behind to stop
			const [tail, nose] = [jam.travelled[car]! - half[car]!, jam.travelled[hit]! + half[hit]!];
			const riding = riders.some(
				({ way, away, out, along, pace }) =>
					way < 0 &&
					!away &&
					out > EDGE - 1.5 &&
					along > tail - 3 - pace ** 2 / 14 &&
					along < nose + 3
			);
			if (riding) {
				// Nor for ever waiting to: they stay where they are
				if (crash.since > 14) crash.over = false;
				return;
			}
		}
		for (const n of [hit, car]) {
			// Over there already
			if (!jam.queues[OUTER]!.includes(n)) continue;
			const ahead = n === hit ? limit(hit, OUTER) : jam.travelled[hit]! - half[hit]! - half[car]!;
			const by = Math.min(CRAWL * dt, Math.max(0, ahead - jam.travelled[n]!));
			jam.carry(n, jam.travelled[n]! + by, by / dt);
			jam.steer(n, Math.min(by * TURNS, ASIDE - out(n)), dt);
			if (out(n) >= ASIDE - 0.01) jam.leave(n);
		}
	}

	/** One that's no longer in the crash, and back to the traffic if it's still on the road */
	function release(crash: Crash, n: number) {
		stopped.delete(n);
		crash.cars = crash.cars.filter((m) => m !== n);
	}

	/** Out from the shoulder into a gap, and away once whoever's ahead has gone on */
	function pullOut(crash: NonNullable<typeof current>, dt: number) {
		const queue = jam.queues[OUTER]!;
		for (const n of [...crash.cars].reverse()) {
			const at = jam.travelled[n]!;
			if (!queue.includes(n)) {
				const after = queue.find((m) => jam.travelled[m]! < at);
				const room =
					after === undefined ? Infinity : at - half[n]! - jam.travelled[after]! - half[after]!;
				if (after === undefined || room > 1 + speed(after, dt) * 0.5) jam.join(n);
				return;
			}
			const leader = queue[queue.indexOf(n) - 1];
			if (leader !== undefined && jam.travelled[leader]! - half[leader]! - at - half[n]! < 4)
				return;
			release(crash, n);
			return;
		}
	}

	/** Has the riders nearest behind `along` pull over at `stop`, all but the one who's hurt */
	function call(along: number, stop: number, hurt?: number) {
		const helpers = riders
			.map((other, j) => ({ other, j, behind: along - other.along }))
			.filter(
				({ other, j, behind }) =>
					j !== hurt &&
					!other.away &&
					other.way < 0 && // Near enough to get there, and with room to stop
					behind > 6 + other.pace ** 2 / 14 &&
					behind < 90 + other.pace * 5
			)
			// The nearest, and sooner those who needn't cross a lane to get there
			.map(({ other, j, behind }) => ({ j, far: behind + (SHOULDER - other.line) * 30 }))
			.sort((a, b) => a.far - b.far)
			.slice(0, HELPERS)
			.map(({ j }) => j);
		for (const j of helpers) riding.pullOver(j, stop);
		// The last to get there is the patrol
		return helpers.reverse();
	}

	function begin(crash: Omit<NonNullable<typeof current>, 'way' | 'since' | 'smoke' | 'fire'>) {
		current = { way: -1, since: 0, smoke: 0, fire: 0, ...crash };
	}

	function end(t: number) {
		for (const n of current?.cars ?? [closing!.car, closing!.hit]) stopped.delete(n);
		if (current?.spill) riding.recover(current.spill.rider, t);
		for (const j of current?.helpers ?? []) riding.pullOver(j, null);
		current = closing = null;
		sliding = 0;
		next = t + mix(QUIET[0], QUIET[1], hash(t, 7));
		wanted = KINDS[Math.floor(hash(t, 8) * KINDS.length)]!;
		// Cars more often where there's a shoulder to pull over onto
		where =
			wanted === 'car' && hash(t, 10) < 0.5
				? OUTER
				: NEARER[Math.floor(hash(t, 9) * NEARER.length)]!;
	}

	function play(crash: NonNullable<typeof current>) {
		const { since, damage, cars } = crash;
		const { smokes, burns, clear } = DAMAGE[damage];
		// It catches a moment after the smoke, and is put out before the smoke thins
		crash.smoke = smokes && mix(0, 1, since / 1.5) * mix(1, 0, (since - smokes) / 4);
		crash.fire = burns && mix(0, 1, (since - 2) / 3) * mix(1, 0, (since - burns) / 3);
		if (crash.spill) tumble(crash, crash.spill);
		if (since > clear && !crash.over) for (const n of cars) stopped.delete(n);
	}

	function tumble({ since, from, lane }: Crash, { rider, bike, person, out, lands }: Spill) {
		const fly = Math.min(1, since / LANDED);
		const arc = 4 * fly * (1 - fly);
		// Slowing all the way, along the road too once they've landed
		const slide = 1 - (1 - Math.min(1, since / STILL)) ** 2;
		const spin = 1 - (1 - fly) ** 2;
		const push = mix(0, 1, (since - PUSHED[0]) / (PUSHED[1] - PUSHED[0]));
		const stood = Math.min(1, push * 6);
		// The motorcycle cartwheels, and lies on its side until it's stood up
		bike.along = mix(from, lands, slide);
		bike.out = mix(mix(out, lane, slide), EDGE, push);
		bike.height = 2.6 * arc + 0.25 * fly * (1 - stood);
		bike.tip = since < PUSHED[0] ? spin * (Math.PI * 2.5) : (Math.PI / 2) * (1 - stood);
		bike.turn = mix(0, 2.2, slide) * (1 - push);
		// Its rider lands beside it, gets up, and helps push it
		const up = mix(0, 1, since - UP);
		const walk = mix(0, 1, (since - UP - 1) / 3);
		person.along = mix(from, lands + 0.6, slide);
		person.out = mix(mix(out, lane + 0.9, slide), EDGE - 0.5, walk);
		person.height = 3.4 * arc + 0.2 * fly * (1 - up);
		person.tip = (spin * Math.PI * (1 - up)) / 2;
		person.turn = mix(0, 3, slide);
		// Everyone behind rides around it
		riding.carry(rider, bike.along, bike.out);
	}

	return {
		/** The one being cleared up, if there is one */
		current: (): Crash | null => current,
		update(t: number) {
			const dt = t - last;
			last = t;
			if (dt <= 0) return;
			if (!current && !closing && t > next) {
				const any = t > next + PATIENCE;
				if (any || wanted === 'motorcycle') knock(t);
				if (!current && (any || wanted === 'heavy')) shunt(true, t, dt);
				if (!current && !closing && (any || wanted === 'car')) shunt(false, t, dt);
			} else if (current || closing) {
				// Cut short if anyone's picked up, or off the road at a quieter time of day
				if (current && jam.aside.size)
					for (const n of current.cars.filter(gone.car)) release(current, n);
				const cars = current?.cars ?? [closing!.car, closing!.hit];
				const clear =
					current && current.since > DAMAGE[current.damage].clear + (current.over ? LINGER : 0);
				const over = current?.over
					? !cars.length
					: current && current.since > DAMAGE[current.damage].clear + AWAY;
				if (over || cars.some(gone.car) || (current?.spill && gone.rider(current.spill.rider))) {
					end(t);
				} else {
					// In short steps, however fast the day is going by
					const steps = Math.ceil(dt / 0.05);
					for (let s = 0; s < steps; s++) {
						if (closing) close(t, dt / steps);
						else slide(dt / steps);
						if (current?.over && !clear) pullOver(current, dt / steps);
					}
					if (current?.over && clear) pullOut(current, dt);
					if (current && !current.cars.length) end(t);
					if (current) {
						current.since += dt;
						play(current);
					}
				}
			}
			was.set(jam.travelled);
		}
	};
}
