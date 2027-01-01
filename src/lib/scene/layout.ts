// The Penang Bridge across the strait, in metres. x runs east along the bridge, y is up from the
// sea, and z is south, towards the viewer

// The deck rises from the approaches to the main span, where ships pass under it
export const deckY = (x: number) => 9 + 24 * Math.exp(-((x / 650) ** 2));
/** How steeply the deck climbs at x, in radians */
export const deckSlope = (x: number) => Math.atan2(deckY(x + 1) - deckY(x - 1), 2);
export const DECK_HALF = 12;
export const DECK_DEPTH = 3;
export const REACH = 2400;
/** Whether a point is over the deck, seen from above */
export const overDeck = (p: { x: number; z: number }) =>
	Math.abs(p.z) < DECK_HALF && Math.abs(p.x) < REACH;
// Where a lamp with nothing to light goes: past the far end of the camera's view, so it's
// never drawn. Just below the water isn't far enough: the sea is painted behind the scene,
// so a lamp under it would shine through
export const UNSEEN = -1e6;
export const PIER_GAP = 45;
// Lamp posts along both edges of the deck
export const LAMP_GAP = 36;
export const LAMP_FIRST = -REACH + 18;
// The two pylons, each a pair of tapering legs either side of the deck, topped with a spire
export const PYLONS = [-112, 112];
export const LEG_Z = 14;
export const PYLON_HEIGHT = 100;
export const SPIRE = 16;
// Three lanes each way. In Malaysia traffic keeps left, so eastbound runs on the north side.
// Each way's are in order from the median out to the shoulder, which the traffic relies on
export const LANES = [
	{ z: -2.2, way: 1 },
	{ z: -5.6, way: 1 },
	{ z: -9, way: 1 },
	{ z: 2.2, way: -1 },
	{ z: 5.6, way: -1 },
	{ z: 9, way: -1 }
];
/** The lanes going one way, by their place in LANES, from the median out to the shoulder */
export const lanesGoing = (way: number) =>
	LANES.flatMap((lane, l) => (lane.way === way ? [l] : []));
// Bumper to bumper, as it always is
export const CAR_GAP = 7;
// The stretch of the bridge with traffic on it. Both ends are out of view whatever the shape of
// the scene, so nothing is ever seen joining or leaving: the west end is behind the camera, and
// the east end is off to the right of the widest the page gets
const TRAFFIC_WEST = -340;
const TRAFFIC_EAST = 1500;
/** Once along the traffic's stretch of the bridge, after which it comes round again */
export const SPAN = TRAFFIC_EAST - TRAFFIC_WEST;
/** Where something `along` its way down that stretch is, from the end it came in at */
export const roadX = (way: number, along: number) =>
	way > 0 ? TRAFFIC_WEST + along : TRAFFIC_EAST - along;
export const PER_LANE = Math.floor(SPAN / CAR_GAP);
export const CARS = PER_LANE * LANES.length;
// Motorcycles: about 20,000 of the 80,000 or so vehicles a day on the real bridge. Fewer than
// one in four here, as they're through a jam sooner than the cars
export const BIKES = 400;

/** v brought into [0, span), however far below or above it is */
export const wrap = (v: number, span: number) => ((v % span) + span) % span;

/** A repeatable sequence of numbers in [0, 1), the same for the same seed */
export function seeded(seed: number) {
	return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** A number in [0, 1) that looks random, the same for the same n and k */
export function hash(n: number, k: number) {
	const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
	return v - Math.floor(v);
}
