// Where the scene's camera is and what it sees, apart from three.js, which the script that
// paints the sky before the page's first frame is too small to carry

/** Up high off the south shore, looking down on the main span */
export const EYE = [-250, 110, 330] as const;
export const LOOK = [40, 32, 0] as const;

/** How wide it sees up and down, in degrees. Narrow screens step back, to keep both pylons in view */
export const fovAt = (aspect: number) => (aspect < 1 ? 46 : 30);

/** The water as far off as it's seen, where it meets the sky */
const FAR = 15000;

/** How far down a scene of this shape the horizon is, from 0 to 1 */
export function horizonAt(aspect: number) {
	const out = Math.hypot(LOOK[0] - EYE[0], LOOK[2] - EYE[2]);
	const dip = Math.atan2(EYE[1] - LOOK[1], out) - Math.atan2(EYE[1], FAR);
	return (1 - Math.tan(dip) / Math.tan((fovAt(aspect) * Math.PI) / 360)) / 2;
}
