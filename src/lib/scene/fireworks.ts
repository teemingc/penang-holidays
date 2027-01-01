/**
 * A star of a firework: where it ends up, in metres from the burst, as it slows to a stop.
 * One with a `lag`, in seconds, follows that far behind another on the same path, as its tail.
 */
export interface Star {
	x: number;
	y: number;
	z: number;
	tint: number;
	life: number;
	lag: number;
}

export const GOLD = 0xffb45a;
/** A volley's shells are all of one of these */
export const COLOURS = [0xff4458, 0xfff0dc, GOLD, 0x4dff88, 0x8c9cff];

// Evenly about a sphere, each star with a tail of `tail` more, `gap` seconds apart, the last of
// them stopping short by `streak` of the way, so the streak's still there once they slow down
function ball(
	count: number,
	radius: number,
	tint: number,
	life: number,
	tail: number,
	gap: number,
	streak = 0
): Star[] {
	const turn = Math.random() * Math.PI * 2;
	return Array.from({ length: count }, (_, i) => {
		const y = 1 - ((i + 0.5) / count) * 2;
		const a = turn + i * Math.PI * (3 - Math.sqrt(5));
		const r = Math.sqrt(1 - y * y);
		const out = radius * (0.94 + Math.random() * 0.12);
		const lasts = life * (0.85 + Math.random() * 0.3);
		return Array.from({ length: tail + 1 }, (_, k) => {
			const back = k / (tail + 1);
			const far = out * (1 - back * streak);
			return {
				x: Math.cos(a) * r * far,
				y: y * far,
				z: Math.sin(a) * r * far,
				tint,
				life: lasts * (1 - back * 0.5),
				lag: k * gap
			};
		});
	}).flat();
}

/** A clean round ball of dots */
export const peony = (tint: number) => ball(110, 30, tint, 1.7, 2, 0.02);

/** A round ball of fine streaks */
export const chrysanthemum = (tint: number) => ball(80, 34, tint, 1.9, 7, 0.035, 0.3);

/** Gold that hangs in the air in long streaks, sinking a little */
export const willow = () => ball(64, 42, GOLD, 3.4, 16, 0.04, 0.5);
