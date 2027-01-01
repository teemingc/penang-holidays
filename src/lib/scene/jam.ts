import { isHeavy, shapeOf } from './fleet.js';
import { CAR_GAP, CARS, LANES, PER_LANE, SPAN, hash } from './layout.js';

// Into a gap, every driver drives as they do in Penang: most keep up with the car ahead;
// some speed off, weaving through to either side of whoever's in the way; some sit right
// on the bumper of the car in front; and some hog the fast lane at their own pace
type Driver = {
	/** Top speed, units a second; how hard they speed up and brake */
	top: number;
	accel: number;
	brake: number;
	/** The gap kept to the car ahead: standing, and seconds of it at speed */
	standing: number;
	headway: number;
	/** Room wanted to cut into another lane, ahead and behind */
	cut: [number, number];
	/** Makes for the fast lane, by the median, and stays there at their own pace */
	hog: boolean;
	/** How quickly they swing across into the next lane */
	swerve: number;
};

function driver(n: number): Driver {
	// Lorries and buses, slow to get going and to stop. They overtake all the same, and a third
	// of them hog the right lane
	if (isHeavy(shapeOf(n)))
		return {
			top: 17 + hash(n, 1) * 4,
			accel: 2.5,
			brake: 6,
			standing: 6.4,
			headway: 0.7,
			cut: [20, 14],
			hog: hash(n, 2) < 0.33,
			swerve: 1
		};
	const kind = hash(n, 0);
	const r = hash(n, 1);
	// Speeders
	if (kind < 0.25)
		return {
			top: 30 + r * 10,
			accel: 9,
			brake: 14,
			standing: 6,
			headway: 0.3,
			cut: [8, 5],
			hog: false,
			swerve: 3.5
		};
	// Tailgaters
	if (kind < 0.45)
		return {
			top: 21 + r * 5,
			accel: 7,
			brake: 13,
			standing: 5.4,
			headway: 0.1,
			cut: [10, 6],
			hog: false,
			swerve: 2.5
		};
	// Lane hoggers
	if (kind < 0.53)
		return {
			top: 11 + r * 3,
			accel: 3,
			brake: 6,
			standing: 6.4,
			headway: 0.8,
			cut: [12, 8],
			hog: true,
			swerve: 1
		};
	return {
		top: 15 + r * 5,
		accel: 5,
		brake: 8,
		standing: 6.2,
		headway: 0.5,
		cut: [14, 9],
		hog: false,
		swerve: 1.6
	};
}

// Stop, lurch on a few metres, stop: each lane in its own rhythm, the lurch reaching the
// cars further back a moment later. Just the stop and go, about the jam's steady creep of
// four metres every five seconds, which is counted up as it goes
const CREEP = 4 / 5;
function lurch(t: number) {
	const cycle = t / 5;
	const f = cycle - Math.floor(cycle);
	const go = f < 0.3 ? (1 - Math.cos((f / 0.3) * Math.PI)) / 2 : 1;
	return (Math.floor(cycle) + go) * 4 - t * CREEP;
}

// Out of a jam, the traffic flows at about the bridge's limit of 80 km/h: quicker by the
// median, slower by the edge
const FLOW = 22;
const laneSpeed = (l: number) => FLOW * (1.2 - Math.abs(LANES[l]!.z) / 18);

// As fast as anyone goes to catch up with the jam from far behind it
const HURRY = 40;

/**
 * The jam, car by car. Each lane is a queue, front to back. A car's place in it, its slot, says
 * where the jam would have it; one taken out of the queue leaves a gap, and every car behind
 * moves up a slot and drives on to close it. Cars leave at the far end and join again at the
 * back of the shortest lane their way, coming in from the near end, as do the ones that were
 * thrown off once they're gone
 */
export function createJam(
	taken: ReadonlySet<number>,
	parked: ReadonlySet<number>,
	/** In a crash, which moves them: see crashes.ts */
	stopped: ReadonlySet<number> = new Set()
) {
	const drivers = Array.from({ length: CARS }, (_, n) => driver(n));
	// A little irregularity, so the queue doesn't look drawn with a ruler
	const jitter = Array.from({ length: CARS }, (_, i) => Math.sin(i * 12.9898) * 1.2);
	// The room each takes up beyond a car's, and how much of that there is ahead of it
	const extra = Float32Array.from({ length: CARS }, (_, n) =>
		isHeavy(shapeOf(n)) ? shapeOf(n).length - 4.3 : 0
	);
	const pushed = new Float64Array(CARS);
	/** What two in line need on top of what two cars would */
	const apart = (a: number, b: number) => (extra[a]! + extra[b]!) / 2;
	function push(lane: number[]) {
		let sum = 0;
		for (const n of lane) {
			pushed[n] = sum + extra[n]! / 2;
			sum += extra[n]!;
		}
	}
	const travelled = new Float64Array(CARS);
	const pace = new Float32Array(CARS);
	const slot = new Float64Array(CARS);
	// Which lane each car is in, where it is across the deck on its way there, and when it
	// last changed lanes
	const laneOf = Uint8Array.from({ length: CARS }, (_, n) => Math.floor(n / PER_LANE));
	const across = Float32Array.from(laneOf, (l) => LANES[l]!.z);
	const drift = new Float32Array(CARS);
	const changed = new Float64Array(CARS).fill(-Infinity);
	const queues = LANES.map((_, l) => Array.from({ length: PER_LANE }, (_, i) => l * PER_LANE + i));
	const queued = new Uint8Array(CARS).fill(1);
	// Steered off onto the shoulder after a crash, rather than by the lane they're in
	const aside = new Set<number>();
	// The heads of the queues by the far end, no two lanes in line
	const front = LANES.map((_, l) => (PER_LANE - 1) * CAR_GAP + l * 2.3);
	// How far each lane has come; how far apart the cars are, further the fewer there are; and
	// how much of a jam it is, from 1, stop and go, to 0, flowing, each eased towards where the
	// time of day would have them
	const progress = new Float64Array(LANES.length);
	let gap = CAR_GAP;
	let jammed = 1;
	let busy = 1;
	const placed = (n: number, l: number, t: number) =>
		front[l]! +
		progress[l]! -
		slot[n]! * gap -
		pushed[n]! +
		jitter[n]! +
		jammed * lurch(t + l * 1.7 - slot[n]! * 0.12);
	queues.forEach((lane, l) => {
		push(lane);
		lane.forEach((n, q) => {
			slot[n] = q;
			travelled[n] = placed(n, l, 0);
		});
	});
	let last = 0;

	// The shortest lane going the same way as lane l
	function shortest(l: number) {
		let best = l;
		LANES.forEach((lane, m) => {
			if (lane.way === LANES[l]!.way && queues[m]!.length < queues[best]!.length) best = m;
		});
		return best;
	}

	// Driving in from before the near end, out of sight, behind everyone already in the lane.
	// Never straight to where the jam would have it, which can be halfway along the bridge
	function rejoin(n: number, l: number) {
		const lane = queues[l]!;
		const last = lane[lane.length - 1];
		slot[n] = last === undefined ? 0 : slot[last]! + 1;
		laneOf[n] = l;
		across[n] = LANES[l]!.z;
		const behind = last === undefined ? 0 : travelled[last]! - CAR_GAP - apart(last, n);
		travelled[n] = Math.min(0, behind);
		pace[n] = drivers[n]!.top;
		lane.push(n);
		queued[n] = 1;
	}

	const renumber = (lane: number[], from: number) => {
		for (let q = from; q < lane.length; q++) slot[lane[q]!] = q;
	};

	// Stuck behind someone slower with a gap opening up beside them, a driver cuts into it,
	// on whichever side it is. A lane hogger needs no reason to move over to the fast lane,
	// and none to leave it
	function overtake(n: number, l: number, q: number, t: number) {
		const driver = drivers[n]!;
		const lane = queues[l]!;
		const leader = lane[q - 1];
		if (t - changed[n]! < 2) return false;
		const inside = (m: number) => Math.abs(LANES[m]!.z) < Math.abs(LANES[l]!.z);
		if (!driver.hog) {
			if (leader === undefined || pace[leader]! > driver.top * 0.75) return false;
			const room = travelled[leader]! - travelled[n]! - apart(leader, n);
			if (room > driver.standing + 8 + pace[n]! * 0.6) return false;
		}
		const sides = [l - 1, l + 1].filter(
			(m) => LANES[m]?.way === LANES[l]!.way && (!driver.hog || inside(m))
		);
		if (hash(n, t) < 0.5) sides.reverse();
		const [ahead, behind] = driver.cut;
		for (const m of sides) {
			const other = queues[m]!;
			let i = 0;
			while (i < other.length && travelled[other[i]!]! >= travelled[n]!) i++;
			const before = other[i - 1];
			const after = other[i];
			if (before !== undefined && travelled[before]! - travelled[n]! - apart(before, n) < ahead)
				continue;
			if (after !== undefined && travelled[n]! - travelled[after]! - apart(after, n) < behind)
				continue;
			// Well clear of a crash, which is just in front of the car that's stopped
			if (
				after !== undefined &&
				stopped.has(after) &&
				travelled[n]! - travelled[after]! - apart(after, n) < 14
			)
				continue;
			// Across, and everyone behind on both sides takes their new place in the queue
			lane.splice(q, 1);
			renumber(lane, q);
			other.splice(i, 0, n);
			renumber(other, i);
			laneOf[n] = m;
			changed[n] = t;
			return true;
		}
		return false;
	}

	function update(t: number) {
		const dt = Math.max(0, t - last);
		last = t;
		// Eased towards how busy the bridge is, over half a minute or so
		const ease = 1 - Math.exp(-dt / 8);
		gap += (CAR_GAP / Math.max(busy, 0.08) - gap) * ease;
		const jam = Math.min(1, Math.max(0, (busy - 0.55) / 0.3));
		jammed += (jam * jam * (3 - 2 * jam) - jammed) * ease;
		LANES.forEach((_, l) => {
			progress[l]! += dt * (jammed * CREEP + (1 - jammed) * laneSpeed(l));
			// Only as far as the head of the queue leaving at the far end. An empty lane would go on
			// without limit, and the next cars along would race after it and never form a jam
			progress[l] = Math.min(progress[l]!, SPAN + gap - front[l]!);
		});
		queues.forEach((lane, l) => {
			// Out of the queue when picked up, or off the road at this time of day, everyone
			// behind moving up a slot
			for (let q = lane.length - 1; q >= 0; q--) {
				const n = lane[q]!;
				if (!taken.has(n) && !parked.has(n)) continue;
				lane.splice(q, 1);
				queued[n] = 0;
				renumber(lane, q);
			}
			// Past the far end, round to the back of the shortest lane, from the near end
			// leaving everyone else where they were: they move up as the lane goes on
			while (lane.length && travelled[lane[0]!]! >= SPAN) {
				const n = lane.shift()!;
				renumber(lane, 0);
				progress[l]! -= gap + extra[n]!;
				rejoin(n, shortest(l));
			}
		});
		for (const n of aside) if (!stopped.has(n)) aside.delete(n);
		for (let n = 0; n < CARS; n++) {
			if (!queued[n] && !aside.has(n) && !taken.has(n) && !parked.has(n)) {
				rejoin(n, shortest(Math.floor(n / PER_LANE)));
			}
		}
		const moving: number[] = [];
		queues.forEach((lane, l) => {
			// In the order they are on the road: one joined at the back of a lane still catching
			// up can be ahead of the cars it was queued behind, and waits for them to pass
			for (let q = 1; q < lane.length; q++) {
				const n = lane[q]!;
				let p = q;
				while (p > 0 && travelled[lane[p - 1]!]! < travelled[n]!) {
					lane[p] = lane[p - 1]!;
					p--;
				}
				if (p === q) continue;
				lane[p] = n;
				renumber(lane, p);
			}
			push(lane);
			// Behind someone who's stopped, whatever place the jam would have them in
			let blocked = false;
			lane.forEach((n, q) => {
				if (stopped.has(n)) {
					blocked = true;
					return;
				}
				const driver = drivers[n]!;
				// Up with the jam, or driving on to catch it up, held back by whoever's ahead
				let target = placed(n, l, t);
				if (blocked) {
					const behind = travelled[lane[q - 1]!]! - driver.standing - apart(lane[q - 1]!, n);
					if (behind < target) target = Math.max(travelled[n]!, behind);
					else blocked = false;
				}
				const left = target - travelled[n]!;
				if (left < 0.5) {
					// Cut in on, it waits for the jam to move on before closing up again
					if (left > -0.5) travelled[n] = target;
					pace[n] = 0;
					return;
				}
				// A long way behind, with the road ahead all but empty, everyone hurries and bunches up,
				// so an empty bridge is a jam again in about a minute. Closing up a shorter gap, they
				// drive as they always do
				const hurry = Math.min(1, Math.max(0, (left - 100) / 150));
				const top = driver.top + (Math.max(driver.top, HURRY) - driver.top) * hurry;
				const accel = driver.accel + (20 - driver.accel) * hurry;
				const headway = driver.headway + (Math.min(driver.headway, 0.06) - driver.headway) * hurry;
				const leader = lane[q - 1];
				let room = left;
				let limit = Infinity;
				if (leader !== undefined) {
					const standing = driver.standing + apart(leader, n);
					const gap = travelled[leader]! - travelled[n]! - standing - headway * pace[n]!;
					room = Math.min(room, Math.max(0, gap));
					limit = Math.sqrt(2 * driver.brake * Math.max(0, gap)) + pace[leader]!;
				}
				pace[n] = Math.min(pace[n]! + accel * dt, top, Math.sqrt(2 * driver.brake * left), limit);
				travelled[n] = Math.min(travelled[n]! + Math.min(pace[n]! * dt, room), target);
				// Still waiting to come onto the bridge, there's nobody to overtake
				if (travelled[n]! > 0) moving.push(n);
			});
		});
		// Then the overtaking, a car at a time
		for (const n of moving) {
			const l = laneOf[n]!;
			overtake(n, l, slot[n]!, t);
		}
		// Swinging across into the lane they're in
		for (let n = 0; n < CARS; n++) {
			if (aside.has(n)) continue;
			let to = LANES[laneOf[n]!]!.z;
			// Giving anyone on the shoulder beside their lane some room
			for (const m of aside)
				if (laneOf[m] === laneOf[n] && Math.abs(travelled[m]! - travelled[n]!) < 16)
					to = LANES[laneOf[n]!]!.z * 0.92;
			const was = across[n]!;
			across[n] = to + (was - to) * Math.exp(-dt * drivers[n]!.swerve);
			drift[n] = dt > 0 ? (across[n]! - was) / dt : 0;
		}
	}

	return {
		/** The cars in each lane, front to back */
		queues,
		/** How far along its way each car has come, how fast, and where it is across the deck */
		travelled,
		pace,
		across,
		/** How fast each car is moving across the deck */
		drift,
		update,
		/** Where a car in a crash has got to, and how fast it's going */
		carry(n: number, along: number, speed: number) {
			travelled[n] = along;
			pace[n] = speed;
		},
		/** The cars in a crash that are on the shoulder, or on their way there */
		aside: aside as ReadonlySet<number>,
		/** Steers one in a crash `by` further out from the median, over `dt` */
		steer(n: number, by: number, dt: number) {
			aside.add(n);
			across[n]! -= LANES[laneOf[n]!]!.way * by;
			drift[n] = (-LANES[laneOf[n]!]!.way * by) / dt;
		},
		/** Over on the shoulder, it's out of its lane, for everyone behind to pass */
		leave(n: number) {
			const lane = queues[laneOf[n]!]!;
			const q = lane.indexOf(n);
			lane.splice(q, 1);
			renumber(lane, q);
			queued[n] = 0;
			pace[n] = drift[n] = 0;
		},
		/** Back in its lane where it is, still on the shoulder until it's no longer stopped */
		join(n: number) {
			const lane = queues[laneOf[n]!]!;
			const q = lane.filter((m) => travelled[m]! >= travelled[n]!).length;
			lane.splice(q, 0, n);
			renumber(lane, q);
			queued[n] = 1;
		},
		/** How busy the bridge is, from 0, empty, to 1, a jam */
		busy(level: number) {
			busy = level;
		}
	};
}

export type Jam = ReturnType<typeof createJam>;
