import { expect, test } from 'vitest';
import { shapeOf } from './fleet';
import { createJam } from './jam';
import { CARS, LANES, hash } from './layout';
import { createRiders } from './riders';
import { busyAt } from './traffic';

test.each([12, 22])(
	'motorcycles weave between the cars, not through them, at %i:00',
	(hour) => {
		const busy = busyAt(hour * 60);
		const parked = new Set<number>();
		for (let n = 0; n < CARS; n++) if (hash(n, 9) >= busy) parked.add(n);
		const jam = createJam(new Set(), parked);
		jam.busy(busy);
		const { riders, update } = createRiders(jam, (i) => hash(i, 5) >= busy);
		let t = 0;
		let rode = 0;
		let hit = 0;
		let crossed = 0;
		const shapes = Array.from({ length: CARS }, (_, n) => shapeOf(n));
		const lines = riders.map((rider) => rider.line);
		for (let f = 0; f < 30 * 30; f++) {
			jam.update((t += 1 / 30));
			update(t);
			if (f < 10 * 30) continue;
			riders.forEach((rider, i) => {
				if (rider.away) return;
				rode++;
				if (rider.line !== lines[i]) crossed++;
				lines[i] = rider.line;
				const inside = (n: number) =>
					Math.abs(jam.travelled[n]! - rider.along) < shapes[n]!.length / 2 + 0.8 &&
					Math.abs(Math.abs(jam.across[n]!) - rider.out) < shapes[n]!.width / 2 + 0.2;
				if (LANES.some(({ way }, l) => way === rider.way && jam.queues[l]!.some(inside))) hit++;
			});
		}
		const about = rode / (20 * 30);
		// Each crosses a lane a few times a minute
		expect(crossed / about).toBeGreaterThan(1);
		// A car cutting into the gap as one slips through can still catch it
		expect(hit / rode).toBeLessThan(0.05);
	},
	20_000
);

test('motorcycles come back in a stream, not a heap, when it goes from night to day', () => {
	const parked = new Set<number>();
	const jam = createJam(new Set(), parked);
	let busy = busyAt(3 * 60);
	const { riders, update } = createRiders(jam, (i) => hash(i, 5) >= busy);
	let t = 0;
	const run = (seconds: number) => {
		for (const end = t + seconds; t < end;) {
			jam.update((t += 1 / 30));
			update(t);
		}
	};
	run(2);
	expect(riders.every((rider) => rider.away)).toBe(true);
	busy = busyAt(12 * 60);
	const wanted = riders.filter((_, i) => hash(i, 5) < busy).length;
	for (const seconds of [1, 10, 30, 60]) {
		run(seconds);
		const riding = riders.filter((rider) => !rider.away);
		const heaped = riding.filter((a) =>
			riding.some(
				(b) =>
					b !== a &&
					b.way === a.way &&
					Math.abs(a.along - b.along) < 1.6 &&
					Math.abs(a.out - b.out) < 0.5
			)
		);
		expect(heaped.length).toBeLessThanOrEqual(riding.length * 0.05);
	}
	expect(riders.filter((rider) => !rider.away).length).toBeGreaterThan(wanted * 0.8);
}, 20_000);
