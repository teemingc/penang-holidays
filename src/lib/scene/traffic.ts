import * as THREE from 'three';
import { createBlaze } from './blaze.js';
import type { Bridge } from './bridge.js';
import { SHAPES, bikePaint, carPaint, shapeOf } from './fleet.js';
import { createCrashes } from './crashes.js';
import { createJam } from './jam.js';
import {
	BIKES,
	CARS,
	LANES,
	PER_LANE,
	SPAN,
	UNSEEN,
	deckSlope,
	deckY,
	hash,
	lanesGoing,
	roadX,
	wrap
} from './layout.js';
import { type Model, motorcycleModel, skinned, vehicleModel } from './models.js';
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

// The stretch of the bridge near enough to hear anyone
const HEARD: [number, number] = [-130, 190];

// Where a vehicle's too far off for its wheels to be made out, and a simpler model will do
const FAR = 60;
// Sooner for a motorcycle, being so much smaller
const BIKE_FAR = -40;

/**
 * All of one kind of vehicle, drawn together: those near enough in full, the rest simply.
 * Filled afresh each frame with the ones on the road
 */
function createHerd({
	scene,
	model,
	material,
	size,
	beyond
}: {
	scene: THREE.Scene;
	model: Model;
	material: THREE.Material;
	size: number;
	/** Where the simple ones start */
	beyond: number;
}) {
	const [near, far] = [model.near, model.far].map((geometry) => {
		const mesh = new THREE.InstancedMesh(geometry, material, size);
		mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3);
		mesh.frustumCulled = false;
		scene.add(mesh);
		return mesh;
	}) as [THREE.InstancedMesh, THREE.InstancedMesh];
	return {
		clear() {
			near.count = far.count = 0;
		},
		add(matrix: THREE.Matrix4, colour: THREE.Color, x: number) {
			const mesh = x < beyond ? near : far;
			mesh.setMatrixAt(mesh.count, matrix);
			mesh.setColorAt(mesh.count++, colour);
		},
		done() {
			for (const mesh of [near, far]) {
				mesh.instanceMatrix.needsUpdate = true;
				mesh.instanceColor!.needsUpdate = true;
			}
		}
	};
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

	const skinOf = (model: Model, roughness = 0.35) =>
		skinned(
			bridge.lampLit(new THREE.MeshStandardMaterial({ map: model.skin, roughness, metalness: 0.1 }))
		);

	// The jam: every car one of its kind, in its own paint
	const shapes = Array.from({ length: CARS }, (_, n) => shapeOf(n));
	const colours = Array.from({ length: CARS }, (_, n) => new THREE.Color(carPaint(n)));
	const kinds = new Map(
		SHAPES.map((shape) => {
			const model = vehicleModel(shape);
			const size = shapes.filter((s) => s === shape).length;
			return [
				shape,
				{ model, herd: createHerd({ scene, model, material: skinOf(model), size, beyond: FAR }) }
			];
		})
	);
	// Each car's pair of lights on the end facing the viewer, just off the bumper: headlights
	// coming, tail lights going. They come on as it gets dark
	const pairs = (way: number) => new Array(lanesGoing(way).length * PER_LANE * 2 * 3).fill(0);
	const headlights = bridge.lights(pairs(-1), 0xfff6e0, 8);
	const taillights = bridge.lights(pairs(1), 0xff2a1a, 7);

	function drive(t: number) {
		jam.update(t);
		const heads = headlights.geometry.attributes.position as THREE.BufferAttribute;
		const tails = taillights.geometry.attributes.position as THREE.BufferAttribute;
		for (const { herd } of kinds.values()) herd.clear();
		let h = 0;
		let k = 0;
		LANES.forEach((lane, l) => {
			for (let i = 0; i < PER_LANE; i++) {
				const n = l * PER_LANE + i;
				const along = jam.travelled[n]!;
				const x = roadX(lane.way, along);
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
				dummy.scale.setScalar(1);
				dummy.updateMatrix();
				if (!gone) kinds.get(shapes[n]!)!.herd.add(dummy.matrix, colours[n]!, x);
				// The west end of each car faces the viewer
				const end = x - shapes[n]!.length / 2 - 0.1;
				for (const side of [-0.65, 0.65]) {
					const ly = gone ? UNSEEN : y;
					if (lane.way < 0) heads.setXYZ(h++, end, ly + 0.7, z + side);
					else tails.setXYZ(k++, end, ly + 0.8, z + side);
				}
			}
		});
		for (const { herd } of kinds.values()) herd.done();
		heads.needsUpdate = tails.needsUpdate = true;
	}

	const bike = motorcycleModel();
	const bikeColours = Array.from({ length: BIKES }, (_, i) => new THREE.Color(bikePaint(i)));
	const bikes = createHerd({
		scene,
		model: bike,
		material: skinOf(bike, 0.5),
		size: BIKES,
		beyond: BIKE_FAR
	});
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
		bikes.clear();
		riders.forEach((rider, i) => {
			const { way, along } = rider;
			const x = roadX(way, along);
			const z = -way * rider.out;
			const yaw = -Math.atan2(-way * rider.drift, way * Math.max(rider.pace, 2));
			const y = deckY(x) + 0.1;
			const slope = deckSlope(x);
			const off = resting(i) || rider.away;
			const gone = off || missing(i);
			// Knocked over, it's drawn in the crash instead
			const hidden = gone || rider.held;
			spots.set(off ? [0, UNSEEN, 0] : [x, y, z], (CARS + i) * 3);
			dummy.position.set(x, y, z);
			dummy.rotation.set(0, yaw, way > 0 ? slope : -slope);
			dummy.scale.setScalar(1);
			dummy.updateMatrix();
			if (!hidden) bikes.add(dummy.matrix, bikeColours[i]!, x);
			const facing = way < 0 ? heads : tails;
			const unlit = way < 0 ? tails : heads;
			facing.setXYZ(i, x - 1.1, hidden ? UNSEEN : y + 0.9, z);
			unlit.setXYZ(i, 0, UNSEEN, 0);
		});
		bikes.done();
		heads.needsUpdate = tails.needsUpdate = true;
	}

	// A crash: the motorcycle and its rider apart, bits flying off, the cars' hazard lights, the
	// blue light of the patrol, and smoke and flames
	const crashes = createCrashes(jam, riding, stopped, {
		car: (n) => taken.has(n) || parked.has(n),
		rider: missing
	});
	const fallen = new THREE.Mesh(bike.machine, skinOf(bike, 0.5));
	const person = new THREE.Mesh(bike.person, fallen.material);
	const BITS = 16;
	const bits = new THREE.InstancedMesh(
		new THREE.BoxGeometry(0.28, 0.06, 0.16),
		bridge.lampLit(new THREE.MeshStandardMaterial({ roughness: 0.6 })),
		BITS
	);
	// Turned over about the middle, not the wheels
	fallen.rotation.order = person.rotation.order = 'YXZ';
	bits.frustumCulled = false;
	scene.add(fallen, person, bits);
	const hazards = bridge.lights(new Array(2 * 4 * 3).fill(0), 0xff9a1a, 9);
	const beacon = bridge.lights(new Array(3).fill(0), 0x2a6aff, 12);
	const blaze = createBlaze(scene, bridge.glow);
	hazards.frustumCulled = beacon.frustumCulled = false;

	// In real seconds, so they don't flicker while the sun's dragged and the traffic's sped up
	let blink = 0;

	function crash(t: number, dt: number) {
		blink += dt;
		crashes.update(t);
		const now = crashes.current();
		for (const object of [bits, hazards, beacon]) object.visible = !!now;
		fallen.visible = person.visible = !!now?.spill;
		if (!now) return blaze.update(dt, null);
		const { way, since, cars, spill } = now;
		const at = (along: number, out: number, height: number) => {
			const x = roadX(way, along);
			return [x, deckY(x) + 0.1 + height, -way * out] as const;
		};
		if (spill) {
			fallen.material.color.copy(bikeColours[spill.rider]!);
			for (const [mesh, one] of [
				[fallen, spill.bike],
				[person, spill.person]
			] as const) {
				mesh.position.set(...at(one.along, one.out, one.height));
				mesh.rotation.set(one.tip, (way > 0 ? 0 : Math.PI) + one.turn, 0);
			}
		}
		// From the motorcycle, or under the bonnet of whoever ran into the back of someone
		const from = shapes[cars[0]!]!;
		const source = spill
			? at(spill.bike.along, spill.bike.out, 0.6)
			: at(
					jam.travelled[cars[0]!]! + from.length / 2 - 0.6,
					Math.abs(jam.across[cars[0]!]!),
					from.bonnet ?? from.belt + 0.3
				);
		blaze.update(dt, { at: source, smoke: now.smoke, fire: now.fire });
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
		const lit = stopped.has(cars[0]!) && blink % 0.8 < 0.45;
		for (let i = 0; i < 8; i++) {
			const car = cars[i >> 2];
			if (car === undefined) {
				ends.setXYZ(i, 0, UNSEEN, 0);
				continue;
			}
			const half = shapes[car]!.length / 2 + 0.1;
			const [x, y, z] = at(
				jam.travelled[car]! + (i % 4 < 2 ? half : -half),
				Math.abs(jam.across[car]!) + (i % 2 ? 0.75 : -0.75),
				0.9
			);
			ends.setXYZ(i, x, lit ? y : UNSEEN, z);
		}
		ends.needsUpdate = true;
		// Gone with the patrol, if that's been picked up
		const first = now.helpers[0];
		const patrol = first === undefined || missing(first) ? undefined : riders[first];
		const light = beacon.geometry.attributes.position as THREE.BufferAttribute;
		const [x, y, z] = patrol ? at(patrol.along, patrol.out, 1.9) : [0, UNSEEN, 0];
		// Two flashes, and a pause: under three a second, the most that's safe for anyone
		// sensitive to flashing
		const phase = blink % 1.1;
		light.setXYZ(0, x, phase < 0.12 || (phase > 0.24 && phase < 0.36) ? y : UNSEEN, z);
		light.needsUpdate = true;
	}

	// The racers, each round and round its fast lane, gone for a while between passes
	const racerShape = SHAPES[0]!;
	const racers = new THREE.InstancedMesh(
		kinds.get(racerShape)!.model.near,
		skinOf(kinds.get(racerShape)!.model),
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
			const x = roadX(way, along);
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

	/** The cars with something to honk about: cut up by a motorcycle, or stuck behind a crash */
	function annoyed() {
		const cars = new Set<number>();
		const heard = (x: number) => x > HEARD[0] && x < HEARD[1];
		const now = crashes.current();
		if (now) {
			const queue = jam.queues.find((lane) => lane.includes(now.cars[0]!)) ?? [];
			const first = queue.indexOf(now.cars[0]!);
			for (const n of queue.slice(first, first + 8)) {
				if (heard(spots[n * 3]!)) cars.add(n);
			}
		}
		riders.forEach((rider, i) => {
			if (missing(i) || rider.away || rider.held || Math.abs(rider.drift) < 0.5) return;
			if (!heard(spots[(CARS + i) * 3]!)) return;
			LANES.forEach((lane, l) => {
				if (lane.way !== rider.way) return;
				for (const n of jam.queues[l]!) {
					const room = rider.along - jam.travelled[n]! - shapes[n]!.length / 2;
					const beside = Math.abs(rider.out - Math.abs(jam.across[n]!));
					if (room > -1 && room < 6 && beside < 2) cars.add(n);
				}
			});
		});
		return [...cars];
	}

	return {
		taken,
		annoyed,
		/** The crash being cleared up, if there is one */
		crash: crashes.current,
		/** Where each vehicle is, as x, y, z one after another, by its number */
		spots,

		/** Everything at t, which runs faster while time's sped up, `dt` real seconds on */
		update(t: number, dt: number) {
			drive(t);
			ride(t);
			crash(t, dt);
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
			blaze.light(level);
			headlights.material.opacity = level;
			taillights.material.opacity = level;
			bikeLights.material.opacity = bikeTails.material.opacity = level;
			racerHeads.material.opacity = racerTails.material.opacity = level;
		},

		/** A vehicle's model and paint, and which way it's going, to take it out of the traffic */
		look(id: number, tint: THREE.Color) {
			const car = id < CARS;
			const j = car ? id : id - CARS;
			const model = car ? kinds.get(shapes[j]!)!.model : bike;
			tint.copy((car ? colours : bikeColours)[j]!);
			return {
				car,
				geometry: model.near,
				skin: model.skin,
				length: car ? shapes[j]!.length : 2,
				way: car ? LANES[Math.floor(j / PER_LANE)]!.way : riders[j]!.way
			};
		}
	};
}

export type Traffic = ReturnType<typeof createTraffic>;
