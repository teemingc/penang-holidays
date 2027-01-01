import { expect, test } from 'vitest';
import { createCrashes } from './crashes';
import { createJam } from './jam';
import { CARS, hash } from './layout';
import { createRiders } from './riders';
import { busyAt } from './traffic';

test.each([12, 22])(
	'a crash holds up the traffic, then clears, at %i:00',
	(hour) => {
		const busy = busyAt(hour * 60);
		const parked = new Set<number>();
		for (let n = 0; n < CARS; n++) if (hash(n, 9) >= busy) parked.add(n);
		const stopped = new Set<number>();
		const jam = createJam(new Set(), parked, stopped);
		jam.busy(busy);
		const off = (i: number) => hash(i, 5) >= busy;
		const riding = createRiders(jam, off);
		const crashes = createCrashes(jam, riding, stopped, { car: (n) => parked.has(n), rider: off });

		let t = 0;
		let count = 0;
		let was = crashes.current();
		const helped: number[] = [];
		let closest = Infinity;
		let moved = 0;
		let at = 0;
		for (let f = 0; f < 200 * 30; f++) {
			jam.update((t += 1 / 30));
			riding.update(t);
			crashes.update(t);
			const now = crashes.current();
			if (now && !was) {
				count++;
				at = jam.travelled[now.car]!;
			}
			if (now && stopped.has(now.car)) {
				moved = Math.max(moved, Math.abs(jam.travelled[now.car]! - at));
				// Nobody drives through the car that's stopped
				const queue = jam.queues[now.way > 0 ? 2 : 5]!;
				const next = queue[queue.indexOf(now.car) + 1];
				if (now.since > 3 && next !== undefined)
					closest = Math.min(closest, at - jam.travelled[next]!);
			}
			// Who's there by the time the motorcycle's pushed to the side
			if (now && now.since > 12 && helped.length < count) {
				helped.push(
					now.helpers.filter((j) => {
						const { along, out, pace } = riding.riders[j]!;
						return pace < 0.1 && out > 10 && now.bike.along - along < 14;
					}).length
				);
			}
			was = now;
		}
		expect(count).toBeGreaterThanOrEqual(2);
		expect(moved).toBe(0);
		expect(closest).toBeGreaterThan(4);
		expect(Math.max(...helped)).toBeGreaterThan(1);
		if (!was) expect(stopped.size).toBe(0);
	},
	20_000
);
