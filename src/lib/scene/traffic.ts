import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Bridge } from './bridge.js';
import { SHAPES, type Shape, bikePaint, carPaint, shapeOf } from './fleet.js';
import { createCrashes } from './crashes.js';
import { createJam } from './jam.js';
import {
	BIKES,
	CARS,
	LANES,
	PER_LANE,
	SPAN,
	TRAFFIC_EAST,
	TRAFFIC_WEST,
	UNSEEN,
	deckSlope,
	deckY,
	hash,
	wrap
} from './layout.js';
import { createRiders } from './riders.js';

// How busy the bridge is through the day, from 0, empty, to 1, jammed, by minutes past
// midnight: a jam from six in the morning to nine at night, thinning out after, and nothing at
// all in the small hours
const BUSY: [number, number][] = [
	[0, 0.18],
	[60, 0.06],
	[120, 0],
	[300, 0],
	[330, 0.3],
	[360, 0.85],
	[450, 1],
	[570, 1],
	[630, 0.88],
	[960, 0.88],
	[1050, 1],
	[1170, 1],
	[1260, 0.85],
	[1290, 0.5],
	[1380, 0.3],
	[1440, 0.18]
];
export function busyAt(minutes: number) {
	const m = wrap(minutes, 1440);
	const i = BUSY.findIndex(([at]) => at > m);
	const [a, x] = BUSY[i - 1]!;
	const [b, y] = BUSY[i]!;
	return x + ((y - x) * (m - a)) / (b - a);
}

// Street racing in the small hours, when there's no one else about: a few cars flat out down
// the fast lanes, between half past one and half past four, by minutes past midnight
const RACING: [number, number] = [90, 270];
// Two side by side, one pulling away, and one the other way; each round about every minute
const RACERS = [
	{ lane: 0, speed: 76, colour: '#e8ff3a', from: 700 },
	{ lane: 1, speed: 71, colour: '#ff6a1a', from: 720 },
	{ lane: 3, speed: 68, colour: '#f4f4f2', from: 0 }
];

/** How dark the windows are, and a rider's clothes, next to the paint */
const GLASS = 0.16;
const CLOTHES = 0.45;

/** A box standing on `floor`, drawn in towards its top, its paint darkened by `shade` */
function box(
	[from, to]: [number, number],
	[floor, top]: [number, number],
	width: number,
	{ shade = 1, taper = 0 } = {}
) {
	const geometry = new THREE.BoxGeometry(to - from, top - floor, width);
	const at = geometry.attributes.position as THREE.BufferAttribute;
	for (let i = 0; i < at.count; i++) {
		if (at.getY(i) < 0) continue;
		at.setX(i, at.getX(i) - Math.sign(at.getX(i)) * taper);
		at.setZ(i, at.getZ(i) - Math.sign(at.getZ(i)) * taper * 0.35);
	}
	geometry.computeVertexNormals();
	geometry.setAttribute(
		'color',
		new THREE.Float32BufferAttribute(new Array(at.count * 3).fill(shade), 3)
	);
	return geometry.translate((from + to) / 2, (floor + top) / 2, 0);
}

/** A body, windows all round and a roof */
function carModel({ length, width, height, waist, back, front }: Shape) {
	const roof = height - 0.12;
	return mergeGeometries([
		box([-length / 2, length / 2], [0.2, waist], width),
		box([back, front], [waist, roof], width - 0.1, { shade: GLASS, taper: 0.3 }),
		box([back + 0.25, front - 0.25], [roof, height], width - 0.3)
	]);
}

/**
 * The cars in the jam and the motorcycles weaving through it. Vehicles are numbered: the cars
 * first, then the motorcycles
 */
export function createTraffic(scene: THREE.Scene, bridge: Bridge) {
	// The ones that have been picked up, and are out of the traffic
	const taken = new Set<number>();
	// The ones off the road at this time of day
	const parked = new Set<number>();
	let busy = 1;
	let racing = false;
	// Where each car and motorcycle is, for picking them up
	const spots = new Float32Array((CARS + BIKES) * 3);
	const dummy = new THREE.Object3D();
	// Stopped by a crash
	const stopped = new Set<number>();
	const jam = createJam(taken, parked, stopped);

	// The jam: every car an instance of the model of its kind
	const shapes = Array.from({ length: CARS }, (_, n) => shapeOf(n));
	// Which of its kind each one is
	const nth = new Uint16Array(CARS);
	const kinds = new Map(
		SHAPES.map((shape) => {
			let count = 0;
			shapes.forEach((s, n) => {
				if (s === shape) nth[n] = count++;
			});
			const mesh = new THREE.InstancedMesh(
				carModel(shape),
				bridge.lampLit(
					new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1, vertexColors: true })
				),
				count
			);
			scene.add(mesh);
			return [shape, mesh];
		})
	);
	const meshOf = (n: number) => kinds.get(shapes[n]!)!;
	for (let n = 0; n < CARS; n++) meshOf(n).setColorAt(nth[n]!, new THREE.Color(carPaint(n)));
	// Each car's pair of lights on the end facing the viewer, just off the bumper: headlights
	// coming, tail lights going. They come on as it gets dark
	const headlights = bridge.lights(new Array(PER_LANE * 3 * 2 * 3).fill(0), 0xfff6e0, 8);
	const taillights = bridge.lights(new Array(PER_LANE * 3 * 2 * 3).fill(0), 0xff2a1a, 7);

	function drive(t: number) {
		jam.update(t);
		const heads = headlights.geometry.attributes.position as THREE.BufferAttribute;
		const tails = taillights.geometry.attributes.position as THREE.BufferAttribute;
		let h = 0;
		let k = 0;
		LANES.forEach((lane, l) => {
			for (let i = 0; i < PER_LANE; i++) {
				const n = l * PER_LANE + i;
				const along = jam.travelled[n]!;
				const x = lane.way > 0 ? TRAFFIC_WEST + along : TRAFFIC_EAST - along;
				const z = jam.across[n]!;
				// Nosing the way it's swerving
				const yaw = -Math.atan2(jam.drift[n]!, lane.way * Math.max(jam.pace[n]!, 4));
				const y = deckY(x) + 0.1;
				const slope = deckSlope(x);
				// Waiting its turn to come onto the bridge, it isn't there yet
				const off = parked.has(n) || along < 0;
				const gone = taken.has(n) || off;
				spots.set(off ? [0, UNSEEN, 0] : [x, y, z], n * 3);
				dummy.position.set(x, y, z);
				dummy.rotation.set(0, yaw, lane.way > 0 ? slope : -slope);
				dummy.scale.setScalar(gone ? 0 : 1);
				dummy.updateMatrix();
				meshOf(n).setMatrixAt(nth[n]!, dummy.matrix);
				// The west end of each car faces the viewer
				const end = x - shapes[n]!.length / 2 - 0.1;
				for (const side of [-0.65, 0.65]) {
					const ly = gone ? UNSEEN : y;
					if (lane.way < 0) heads.setXYZ(h++, end, ly + 0.7, z + side);
					else tails.setXYZ(k++, end, ly + 0.8, z + side);
				}
			}
		});
		for (const mesh of kinds.values()) mesh.instanceMatrix.needsUpdate = true;
		heads.needsUpdate = tails.needsUpdate = true;
	}

	// Small motorcycles, a rider on each
	const machine = mergeGeometries([
		box([-0.95, 0.95], [0.15, 0.8], 0.4),
		box([0.45, 0.65], [0.8, 1.1], 0.65)
	]);
	const bikeGeometry = mergeGeometries([
		machine,
		box([-0.45, 0.1], [0.8, 1.4], 0.5, { shade: CLOTHES }),
		box([-0.3, 0], [1.4, 1.7], 0.28)
	]);
	const bikes = new THREE.InstancedMesh(
		bikeGeometry,
		bridge.lampLit(
			new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1, vertexColors: true })
		),
		BIKES
	);
	for (let i = 0; i < BIKES; i++) {
		bikes.setColorAt(i, new THREE.Color(bikePaint(i)));
	}
	scene.add(bikes);
	const bikeLights = bridge.lights(new Array(BIKES * 3).fill(0), 0xfff6e0, 3);
	const bikeTails = bridge.lights(new Array(BIKES * 3).fill(0), 0xff2a1a, 2.4);
	// Fewer about the quieter the bridge is
	const resting = (i: number) => hash(i, 5) >= busy;
	const missing = (i: number) => taken.has(CARS + i) || resting(i);
	const riding = createRiders(jam, missing);
	const { riders, update: weave } = riding;

	function ride(t: number) {
		weave(t);
		const heads = bikeLights.geometry.attributes.position as THREE.BufferAttribute;
		const tails = bikeTails.geometry.attributes.position as THREE.BufferAttribute;
		riders.forEach((rider, i) => {
			const { way, along } = rider;
			const x = way > 0 ? TRAFFIC_WEST + along : TRAFFIC_EAST - along;
			const z = -way * rider.out;
			const yaw = -Math.atan2(-way * rider.drift, way * Math.max(rider.pace, 2));
			const y = deckY(x) + 0.1;
			const slope = deckSlope(x);
			const off = resting(i);
			const gone = missing(i);
			// Knocked over, it's drawn in the crash instead
			const hidden = gone || rider.held;
			spots.set(off ? [0, UNSEEN, 0] : [x, y, z], (CARS + i) * 3);
			dummy.position.set(x, y, z);
			dummy.rotation.set(0, yaw, way > 0 ? slope : -slope);
			dummy.scale.setScalar(hidden ? 0 : 1);
			dummy.updateMatrix();
			bikes.setMatrixAt(i, dummy.matrix);
			const facing = way < 0 ? heads : tails;
			const unlit = way < 0 ? tails : heads;
			facing.setXYZ(i, x - 1.1, hidden ? UNSEEN : y + 0.9, z);
			unlit.setXYZ(i, 0, UNSEEN, 0);
		});
		bikes.instanceMatrix.needsUpdate = true;
		heads.needsUpdate = tails.needsUpdate = true;
	}

	// A crash: the motorcycle and its rider apart, bits flying off, the car's hazard lights and
	// the blue light of the patrol
	const crashes = createCrashes(jam, riding, stopped, {
		car: (n) => taken.has(n) || parked.has(n),
		rider: missing
	});
	const solid = () =>
		bridge.lampLit(new THREE.MeshStandardMaterial({ roughness: 0.6, vertexColors: true }));
	const fallen = new THREE.Mesh(machine, solid());
	const person = new THREE.Mesh(
		mergeGeometries([
			box([-0.15, 0.15], [0, 1.4], 0.5, { shade: CLOTHES }),
			box([-0.15, 0.15], [1.4, 1.7], 0.28)
		]),
		solid()
	);
	const BITS = 16;
	const bits = new THREE.InstancedMesh(box([-0.2, 0.2], [0, 0.12], 0.3), solid(), BITS);
	// Turned over about the middle, not the wheels
	fallen.rotation.order = person.rotation.order = 'YXZ';
	bits.frustumCulled = false;
	scene.add(fallen, person, bits);
	const hazards = bridge.lights(new Array(4 * 3).fill(0), 0xff9a1a, 9);
	const beacon = bridge.lights(new Array(3).fill(0), 0x2a6aff, 12);
	hazards.frustumCulled = beacon.frustumCulled = false;

	function crash(t: number) {
		crashes.update(t);
		const now = crashes.current();
		for (const object of [fallen, person, bits, hazards, beacon]) object.visible = !!now;
		if (!now) return;
		const { way, since, car } = now;
		const at = (along: number, out: number, height: number) => {
			const x = way > 0 ? TRAFFIC_WEST + along : TRAFFIC_EAST - along;
			return [x, deckY(x) + 0.1 + height, -way * out] as const;
		};
		bikes.getColorAt(now.rider, fallen.material.color);
		person.material.color.copy(fallen.material.color);
		for (const [mesh, one] of [
			[fallen, now.bike],
			[person, now.person]
		] as const) {
			mesh.position.set(...at(one.along, one.out, one.height));
			mesh.rotation.set(one.tip, (way > 0 ? 0 : Math.PI) + one.turn, 0);
		}
		for (let i = 0; i < BITS; i++) {
			// Up, down, and to rest on the road, until they're swept up
			const flight = Math.min(since, 0.6 + hash(i, 21) * 0.7);
			const spread = 1 - Math.exp(-flight * 2);
			const rise = flight * (6 * (0.6 + hash(i, 21) * 0.7)) - 6 * flight * flight;
			dummy.position.set(
				...at(
					now.from + spread * (hash(i, 22) * 7 - 1.5),
					now.lane + spread * (hash(i, 23) - 0.5) * 3.5,
					Math.max(0, rise)
				)
			);
			dummy.rotation.set(flight * 9 * hash(i, 24), i, 0);
			dummy.scale.setScalar(since < 12 ? 1 : 0);
			dummy.updateMatrix();
			bits.setMatrixAt(i, dummy.matrix);
		}
		bits.instanceMatrix.needsUpdate = true;

		const ends = hazards.geometry.attributes.position as THREE.BufferAttribute;
		const lit = stopped.has(car) && since % 0.8 < 0.45;
		const half = shapes[car]!.length / 2 + 0.1;
		for (let i = 0; i < 4; i++) {
			const [x, y, z] = at(
				jam.travelled[car]! + (i < 2 ? half : -half),
				Math.abs(jam.across[car]!) + (i % 2 ? 0.75 : -0.75),
				0.9
			);
			ends.setXYZ(i, x, lit ? y : UNSEEN, z);
		}
		ends.needsUpdate = true;
		const patrol = riders[now.helpers[0]!];
		const light = beacon.geometry.attributes.position as THREE.BufferAttribute;
		const [x, y, z] = patrol ? at(patrol.along, patrol.out, 1.9) : [0, UNSEEN, 0];
		// Two flashes, and a pause
		const phase = since % 0.9;
		light.setXYZ(0, x, phase < 0.12 || (phase > 0.24 && phase < 0.36) ? y : UNSEEN, z);
		light.needsUpdate = true;
	}

	// The racers, each round and round its fast lane, gone for a while between passes
	const racerShape = SHAPES[0]!;
	const racers = new THREE.InstancedMesh(
		kinds.get(racerShape)!.geometry,
		bridge.lampLit(
			new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.4, vertexColors: true })
		),
		RACERS.length
	);
	RACERS.forEach((racer, i) => racers.setColorAt(i, new THREE.Color(racer.colour)));
	scene.add(racers);
	const racerHeads = bridge.lights(new Array(RACERS.length * 2 * 3).fill(0), 0xfff6e0, 9);
	const racerTails = bridge.lights(new Array(RACERS.length * 2 * 3).fill(0), 0xff2a1a, 8);
	function race(t: number) {
		const heads = racerHeads.geometry.attributes.position as THREE.BufferAttribute;
		const tails = racerTails.geometry.attributes.position as THREE.BufferAttribute;
		RACERS.forEach((racer, i) => {
			const { way, z } = LANES[racer.lane]!;
			const along = wrap(racer.from + racer.speed * t, SPAN * 2.3);
			const out = !racing || along > SPAN;
			const x = way > 0 ? TRAFFIC_WEST + along : TRAFFIC_EAST - along;
			const y = deckY(x) + 0.1;
			const slope = deckSlope(x);
			dummy.position.set(x, y, z);
			dummy.rotation.set(0, way > 0 ? 0 : Math.PI, way > 0 ? slope : -slope);
			dummy.scale.setScalar(out ? 0 : 1);
			dummy.updateMatrix();
			racers.setMatrixAt(i, dummy.matrix);
			for (const [k, side] of [-0.65, 0.65].entries()) {
				const ly = out ? UNSEEN : y;
				const facing = way < 0 ? heads : tails;
				const hidden = way < 0 ? tails : heads;
				facing.setXYZ(i * 2 + k, x - racerShape.length / 2 - 0.1, ly + 0.75, z + side);
				hidden.setXYZ(i * 2 + k, 0, UNSEEN, 0);
			}
		});
		racers.instanceMatrix.needsUpdate = true;
		heads.needsUpdate = tails.needsUpdate = true;
	}

	return {
		taken,
		/** Where each vehicle is, as x, y, z one after another, by its number */
		spots,

		update(t: number) {
			drive(t);
			ride(t);
			crash(t);
			race(t);
		},

		/**
		 * The traffic for the time of day, `minutes` past midnight: as many cars and motorcycles
		 * as there are about then, the rest off the road, and the racers out in the small hours
		 */
		at(minutes: number) {
			busy = busyAt(minutes);
			jam.busy(busy);
			for (let n = 0; n < CARS; n++) {
				if (hash(n, 9) >= busy) parked.add(n);
				else parked.delete(n);
			}
			racing = minutes >= RACING[0] && minutes < RACING[1];
		},

		/** The lights come on as the sky darkens */
		light(level: number) {
			headlights.material.opacity = level;
			taillights.material.opacity = level;
			bikeLights.material.opacity = bikeTails.material.opacity = level;
			racerHeads.material.opacity = racerTails.material.opacity = level;
		},

		/** A vehicle's model and paint, and which way it's going, to take it out of the traffic */
		look(id: number, tint: THREE.Color) {
			const car = id < CARS;
			const j = car ? id : id - CARS;
			if (car) meshOf(j).getColorAt(nth[j]!, tint);
			else bikes.getColorAt(j, tint);
			return {
				car,
				geometry: car ? meshOf(j).geometry : bikeGeometry,
				length: car ? shapes[j]!.length : 2,
				way: car ? LANES[Math.floor(j / PER_LANE)]!.way : riders[j]!.way
			};
		}
	};
}

export type Traffic = ReturnType<typeof createTraffic>;
