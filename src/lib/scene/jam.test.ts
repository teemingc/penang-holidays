import { expect, test } from 'vitest';
import { createJam } from './jam';
import { CARS, hash } from './layout';
import { busyAt } from './traffic';

// The bridge from the near end to the far one, but for a little at each, all out of view
const inView = (travelled: number) => travelled > 60 && travelled < 1780;

test.each([12, 21, 22])('cars thrown off at %i:00 drive back in from the end', (hour) => {
	const taken = new Set<number>();
	const parked = new Set<number>();
	const jam = createJam(taken, parked);
	const busy = busyAt(hour * 60);
	jam.busy(busy);
	for (let n = 0; n < CARS; n++) if (hash(n, 9) >= busy) parked.add(n);
	let t = 0;
	const run = (seconds: number, each = () => {}) => {
		for (let f = 0; f < seconds * 30; f++) {
			jam.update((t += 1 / 30));
			each();
		}
	};
	run(10);

	for (let n = 0; n < CARS; n++) if (!parked.has(n) && inView(jam.travelled[n]!)) taken.add(n);
	const thrown = new Set(taken);
	expect(thrown.size).toBeGreaterThan(100);
	const before = jam.travelled.slice();
	const popped = new Set<number>();
	const back = new Set<number>();
	const watch = () => {
		for (let n = 0; n < CARS; n++) {
			if (parked.has(n) || taken.has(n)) continue;
			const at = jam.travelled[n]!;
			if (inView(at)) {
				if (Math.abs(at - before[n]!) > 5) popped.add(n);
				if (thrown.has(n)) back.add(n);
			}
			before[n] = at;
		}
	};
	for (const n of thrown) before[n] = -Infinity;
	run(1, watch);
	// They sink a few at a time
	while (taken.size) {
		for (const n of [...taken].slice(0, 20)) taken.delete(n);
		run(0.2, watch);
	}
	run(40, watch);
	expect([...popped]).toEqual([]);
	expect(back.size).toBeGreaterThan(50);
});

test('the bridge fills up again within a minute or so of the small hours', () => {
	const parked = new Set(Array.from({ length: CARS }, (_, n) => n));
	const jam = createJam(new Set(), parked);
	jam.busy(0);
	let t = 0;
	while (t < 30) jam.update((t += 1 / 10));
	parked.clear();
	jam.busy(1);
	while (t < 105) jam.update((t += 1 / 10));
	expect(jam.travelled.filter(inView).length).toBeGreaterThan(CARS * 0.75);
});
