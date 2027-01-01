import { expect, test } from 'vitest';
import { createCrashes } from './crashes';
import { isHeavy, shapeOf } from './fleet';
import { createJam } from './jam';
import { CARS, hash } from './layout';
import { createRiders } from './riders';
import { busyAt } from './traffic';

function setUp(hour: number) {
	const busy = busyAt(hour * 60);
	const parked = new Set<number>();
	for (let n = 0; n < CARS; n++) if (hash(n, 9) >= busy) parked.add(n);
	const taken = new Set<number>();
	const stopped = new Set<number>();
	const jam = createJam(taken, parked, stopped);
	jam.busy(busy);
	const off = (i: number) => hash(i, 5) >= busy;
	const riding = createRiders(jam, off);
	const crashes = createCrashes(jam, riding, stopped, {
		car: (n) => taken.has(n) || parked.has(n),
		rider: off
	});
	let t = 0;
	return {
		jam,
		riding,
		crashes,
		stopped,
		taken,
		step(dt: number) {
			jam.update((t += dt));
			riding.update(t);
			crashes.update(t);
		},
		/** The cars on the road that no lane has, nor the shoulder */
		lost() {
			const placed = new Set([...jam.queues.flat(), ...jam.aside]);
			return Array.from({ length: CARS }, (_, n) => n).filter(
				(n) => !parked.has(n) && !taken.has(n) && !placed.has(n)
			);
		}
	};
}

const half = (n: number) => shapeOf(n).length / 2;

// A car can slip out of its lane unnoticed at one frame rate and not at another
test.each([
	[12, 30],
	[22, 60]
])(
	'every kind of crash holds up the traffic, then clears, at %i:00, %i frames a second',
	(hour, rate) => {
		const { jam, riding, crashes, stopped, step, lost } = setUp(hour);
		const kinds = new Set<string>();
		let going = false;
		let cars: number[] = [];
		let helped = 0;
		let closest = Infinity;
		let longest = 0;
		for (let f = 0; f < 20 * 60 * rate; f++) {
			step(1 / rate);
			const now = crashes.current();
			if (now && !going) {
				cars = now.cars;
				const heavy = cars.some((n) => isHeavy(shapeOf(n)));
				kinds.add(now.spill ? 'motorcycle' : heavy ? 'heavy' : 'car');
				kinds.add(`lane ${jam.queues.findIndex((lane) => lane.includes(cars[0]!))}`);
			}
			if (!now && going) expect(stopped.size).toBe(0);
			going = !!now;
			if (!now) continue;
			// Drawn from wherever its cars are, so there's always one
			expect(now.cars.length).toBeGreaterThan(0);
			longest = Math.max(longest, now.since);
			if (now.fire > 0.9) kinds.add('fire');
			if (now.smoke > 0.9) kinds.add('smoke');
			// Both of them out of the way
			if (jam.aside.size === 2 && !jam.queues[5]!.some((n) => jam.aside.has(n)))
				kinds.add('shoulder');
			// Who's there by the time a motorcycle would be pushed to the side
			if (now.since > 12 && now.since < 13) {
				const there = now.helpers.filter(
					(j) => riding.riders[j]!.pace < 0.1 && riding.riders[j]!.out > 10
				);
				helped = Math.max(helped, there.length);
			}
			// Nobody drives into the back of them while they're in the road
			if (now.since > 3) {
				const lane = jam.queues.find((queue) => queue.includes(cars[0]!)) ?? [];
				const next = lane[lane.indexOf(cars[0]!) + 1];
				if (stopped.has(cars[0]!) && next !== undefined) {
					const back = jam.travelled[cars[0]!]! - half(cars[0]!);
					closest = Math.min(closest, back - jam.travelled[next]! - half(next));
				}
			}
		}
		expect([...kinds].sort()).toEqual(
			[
				'car',
				'fire',
				'heavy',
				'lane 3',
				'lane 4',
				'lane 5',
				'motorcycle',
				'shoulder',
				'smoke'
			].sort()
		);
		expect(helped).toBeGreaterThan(1);
		expect(closest).toBeGreaterThan(-0.1);
		expect(longest).toBeLessThan(90);
		expect(lost()).toEqual([]);
	},
	60_000
);

test('a car picked up from the shoulder goes back to the traffic when it returns', () => {
	const { jam, crashes, stopped, taken, step, lost } = setUp(22);
	const until = (done: () => boolean) => {
		for (let f = 0; f < 20 * 60 * 30 && !done(); f++) step(1 / 30);
		expect(done()).toBe(true);
	};
	until(() => jam.aside.size === 2);
	const [car] = jam.aside;
	taken.add(car!);
	until(() => !crashes.current());
	expect(stopped.size).toBe(0);
	taken.delete(car!);
	step(1 / 30);
	expect(jam.queues.flat()).toContain(car);
	expect(lost()).toEqual([]);
}, 30_000);
