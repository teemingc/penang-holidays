import { expect, test } from 'vitest';
import { placeOn, roundIn, swing } from './round';

const round = roundIn(1000, 300, 0);
const at = (angle: number) => {
	const { x, y } = placeOn(round, angle);
	return [x, y] as const;
};

test('hides the sun behind the horizon by night, and the moon by day', () => {
	expect(placeOn(round, Math.PI / 2).shown).toBe(1);
	expect(placeOn(round, Math.PI * 1.5).shown).toBe(0);
});

test('drags to where the pointer is', () => {
	expect(swing(round, 1, ...at(1.2))).toBeCloseTo(1.2);
	expect(swing(round, 1, ...at(0.8))).toBeCloseTo(0.8);
});

test('carries on round past sunrise and sunset, rather than back the other way', () => {
	expect(swing(round, Math.PI * 2 - 0.1, ...at(0.1))).toBeCloseTo(Math.PI * 2 + 0.1);
	expect(swing(round, Math.PI - 0.1, ...at(Math.PI + 0.1))).toBeCloseTo(Math.PI + 0.1);
});

test('stays put near the middle, and never flicks across the sky', () => {
	expect(swing(round, 1, round.cx, round.line)).toBe(1);
	expect(swing(round, 1, ...at(1 + 2))).toBeCloseTo(1.3);
});
