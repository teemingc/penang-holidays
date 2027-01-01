import { LANES, PER_LANE, hash } from './layout.js';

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

/** Lorries are nearly all white */
const LORRY_PAINT: [string, number][] = [
	['#f4f4f2', 76],
	['#b3121b', 6],
	['#2a5599', 6],
	['#e3b81c', 5],
	['#2f7d4a', 4],
	['#dd6a1c', 3]
];
const BUS_PAINT: [string, number][] = [
	['#f4f4f2', 42],
	['#2a5599', 20],
	['#d8c8a0', 12],
	['#b3121b', 10],
	['#e3b81c', 9],
	['#2f7d4a', 7]
];

/** A vehicle's shape, in metres, x running from its middle towards the front: see models.ts */
export interface Shape {
	/** How many in a hundred are one */
	share: number;
	length: number;
	width: number;
	height: number;
	/** The bottom of the windows */
	belt: number;
	/** The windows, from the foot of the rear one, up over the roof, to the foot of the windscreen */
	glass: [number, number, number, number];
	/** How high the bonnet is, and the boot, or the bed of a pickup */
	bonnet?: number;
	boot?: number;
	bed?: boolean;
	/** What's carried behind a lorry's cab, from and to, and how high; or a bus, all windows */
	load?: [number, number, number];
	bus?: boolean;
	axles: number[];
	wheel: number;
	paint: [string, number][];
}

/** The kinds of car, each the size of its commonest model */
const CAR_SHAPES: Shape[] = [
	// Proton Saga
	{
		share: 37,
		length: 4.3,
		width: 1.7,
		height: 1.5,
		belt: 0.92,
		glass: [-1.7, -0.95, 0.2, 1.05],
		bonnet: 0.88,
		boot: 1,
		axles: [1.35, -1.2],
		wheel: 0.3
	},
	// Perodua Myvi
	{
		share: 26,
		length: 3.9,
		width: 1.74,
		height: 1.52,
		belt: 0.95,
		glass: [-1.9, -1.4, 0.25, 1.15],
		bonnet: 0.94,
		axles: [1.25, -1.25],
		wheel: 0.3
	},
	// Honda CR-V
	{
		share: 16,
		length: 4.6,
		width: 1.85,
		height: 1.7,
		belt: 1.08,
		glass: [-2.25, -1.75, 0.2, 1.1],
		bonnet: 1.05,
		axles: [1.4, -1.3],
		wheel: 0.36
	},
	// Perodua Alza
	{
		share: 10,
		length: 4.4,
		width: 1.73,
		height: 1.67,
		belt: 1,
		glass: [-2.15, -1.8, 0.5, 1.45],
		bonnet: 0.97,
		axles: [1.45, -1.3],
		wheel: 0.31
	},
	// Toyota Hilux
	{
		share: 7,
		length: 5.3,
		width: 1.86,
		height: 1.82,
		belt: 1.12,
		glass: [-0.95, -0.7, 0.5, 1.35],
		bonnet: 1.12,
		boot: 1.1,
		bed: true,
		axles: [1.75, -1.4],
		wheel: 0.39
	},
	// Toyota HiAce
	{
		share: 4,
		length: 4.7,
		width: 1.7,
		height: 1.98,
		belt: 1.1,
		glass: [-2.33, -2.25, 1.35, 2.15],
		bonnet: 1.05,
		axles: [1.5, -1.3],
		wheel: 0.33
	}
].map((shape) => ({ ...shape, paint: CAR_PAINT }) as Shape);
/**
 * Lorries and buses, and how many in a hundred of the left lane they are: the law keeps them to
 * it. As many lorries as are registered, and more of the buses and container lorries, which
 * are on the road all day
 */
const HEAVY_SHAPES: Shape[] = [
	// A box lorry
	{
		share: 10,
		length: 7.5,
		width: 2.3,
		height: 3.2,
		belt: 1.45,
		glass: [2.1, 2.1, 3.5, 3.75],
		load: [-3.75, 1.95, 3.2],
		axles: [2.9, -2.1],
		wheel: 0.44,
		paint: LORRY_PAINT
	},
	// A lorry with a forty-foot container
	{
		share: 3,
		length: 16,
		width: 2.5,
		height: 4,
		belt: 1.8,
		glass: [5.8, 5.8, 7.7, 8],
		load: [-8, 5, 4],
		axles: [7.1, 4.3, 3.1, -4.9, -6.2, -7.5],
		wheel: 0.5,
		paint: LORRY_PAINT
	},
	// A bus
	{
		share: 3,
		length: 12,
		width: 2.5,
		height: 3.2,
		belt: 1.35,
		glass: [-5.9, -5.9, 5.9, 5.95],
		bus: true,
		axles: [3.4, -2.9],
		wheel: 0.5,
		paint: BUS_PAINT
	}
];
export const SHAPES = [...CAR_SHAPES, ...HEAVY_SHAPES];
export const isHeavy = (shape: Shape) => HEAVY_SHAPES.includes(shape);

/** The one `at`, from 0 to 1, falls on, each taking up as much room as its share */
function pick<T>(from: readonly T[], share: (one: T) => number, at: number): T {
	let left = at * from.reduce((sum, one) => sum + share(one), 0);
	return from.find((one) => (left -= share(one)) < 0) ?? from[0]!;
}

// The left lane each way is the one by the edge
const LEFT = Math.max(...LANES.map(({ z }) => Math.abs(z)));
const HEAVY = HEAVY_SHAPES.reduce((sum, { share }) => sum + share, 0) / 100;

export function shapeOf(n: number) {
	const left = Math.abs(LANES[Math.floor(n / PER_LANE)]!.z) === LEFT;
	const shapes = left && hash(n, 14) < HEAVY ? HEAVY_SHAPES : CAR_SHAPES;
	return pick(shapes, ({ share }) => share, hash(n, 13));
}
export const carPaint = (n: number) => pick(shapeOf(n).paint, ([, share]) => share, hash(n, 11))[0];
export const bikePaint = (n: number) => pick(BIKE_PAINT, ([, share]) => share, hash(n, 12))[0];
