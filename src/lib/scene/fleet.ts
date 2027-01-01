import { hash } from './layout.js';

// What's driven in Penang, from the registrations data.gov.my publishes, 2010 to 2026. Dealers
// have filed most of them since 2015 without saying which state, so the colours are the
// country's, adjusted by how Penang's differed while its own were complete, up to 2014: more
// white, less red and black

/** Car paint, and how many in a hundred have it */
const CAR_PAINT: [string, number][] = [
	['#f4f4f2', 31],
	['#c3c7cc', 20],
	['#6b6e73', 18],
	['#1c1d20', 8],
	['#b3121b', 7],
	['#2a5599', 7],
	['#5a4334', 4],
	['#3f5f4a', 1],
	['#4b3560', 1],
	['#c8591e', 1],
	['#7a1426', 1],
	['#a88a5e', 1]
];
/** Motorcycles are far brighter: two in three are red, blue or black */
const BIKE_PAINT: [string, number][] = [
	['#c01620', 22],
	['#1f5fbf', 21],
	['#1c1d20', 17],
	['#6b6e73', 7],
	['#f4f4f2', 7],
	['#2f7d4a', 6],
	['#e3b81c', 6],
	['#5b3a86', 5],
	['#c3c7cc', 5],
	['#dd6a1c', 4]
];

/**
 * The kinds of car, each the size of its commonest model in metres, and how many in a hundred
 * are one. The cabin runs from `back` to `front` of the middle, above a body `waist` high
 */
export const SHAPES = [
	// Proton Saga
	{ share: 37, length: 4.3, width: 1.7, height: 1.5, waist: 0.95, back: -1.5, front: 0.95 },
	// Perodua Myvi
	{ share: 26, length: 3.9, width: 1.74, height: 1.52, waist: 0.95, back: -1.9, front: 0.95 },
	// Honda CR-V
	{ share: 16, length: 4.6, width: 1.85, height: 1.7, waist: 1.1, back: -2.2, front: 1 },
	// Perodua Alza
	{ share: 10, length: 4.4, width: 1.73, height: 1.67, waist: 1, back: -2.15, front: 1.4 },
	// Toyota Hilux
	{ share: 7, length: 5.3, width: 1.86, height: 1.82, waist: 1.15, back: -0.9, front: 1.3 },
	// Toyota HiAce
	{ share: 4, length: 4.7, width: 1.7, height: 1.98, waist: 1.15, back: -2.3, front: 2.1 }
];
export type Shape = (typeof SHAPES)[number];

/** The one `at`, from 0 to 1, falls on, each taking up as much room as its share */
function pick<T>(from: readonly T[], share: (one: T) => number, at: number): T {
	let left = at * from.reduce((sum, one) => sum + share(one), 0);
	return from.find((one) => (left -= share(one)) < 0) ?? from[0]!;
}

export const carPaint = (n: number) => pick(CAR_PAINT, ([, share]) => share, hash(n, 11))[0];
export const bikePaint = (n: number) => pick(BIKE_PAINT, ([, share]) => share, hash(n, 12))[0];
export const shapeOf = (n: number) => pick(SHAPES, ({ share }) => share, hash(n, 13));
