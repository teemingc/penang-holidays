// The sun's round of the sky, with the moon opposite it. Not where the sun really is, often
// behind the camera, but where it can be seen and moved

/**
 * An ellipse about the middle of the horizon, its top half the day, rising at its left and
 * setting at its right, and its bottom half the night, behind the horizon. In CSS pixels from
 * the scene's top left
 */
export interface Round {
	cx: number;
	rx: number;
	ry: number;
	/** How far down the horizon is */
	line: number;
}

/** Where the sun or moon is, and how much of it is above the horizon, from 0 to 1 */
export interface Body {
	x: number;
	y: number;
	shown: number;
}

const RADIUS = 24;

/** The round on a scene `width` wide, rising as high as it can without going above `top` */
export const roundIn = (width: number, line: number, top: number): Round => ({
	cx: width / 2,
	rx: Math.min(width * 0.42, 560),
	ry: Math.max(48, line - top - RADIUS - 12),
	line
});

/** What's `angle` round from rising */
export function placeOn({ cx, rx, ry, line }: Round, angle: number): Body {
	const y = line - ry * Math.sin(angle);
	// Going down behind the horizon
	const t = Math.min(1, Math.max(0, (line - y + RADIUS) / (RADIUS * 1.6)));
	return { x: cx - rx * Math.cos(angle), y, shown: t * t * (3 - 2 * t) };
}

/**
 * How far round something at `angle` is once it's dragged towards (x, y). Carried on from where
 * it was rather than wrapping; left be when the pointer's near the middle, where the smallest
 * move would swing it right round; and swung at most so far at a time, so a pointer across the
 * middle takes it smoothly round rather than flicking it to the other side of the sky
 */
export function swing(round: Round, angle: number, x: number, y: number): number {
	const across = (round.cx - x) / round.rx;
	const up = (round.line - y) / round.ry;
	if (Math.hypot(across, up) < 0.25) return angle;
	let to = Math.atan2(up, across);
	while (to - angle > Math.PI) to -= Math.PI * 2;
	while (to - angle < -Math.PI) to += Math.PI * 2;
	return angle + Math.max(-0.3, Math.min(0.3, to - angle));
}
