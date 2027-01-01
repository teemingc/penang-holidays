import * as THREE from 'three';
import { anyBurst, bungaRaya, jalurGemilang, type Burst, type Star } from './fireworks.js';

// Spent drops and sparks are parked behind the camera, where nothing is drawn
const PARKED = [0, 0, 100_000];
const DROPS = 600;
const SPARKS = 6000;
// How quickly the air slows a spark down
const DRAG = 1.8;

interface Shell {
	at: number;
	x: number;
	y: number;
	z: number;
	rise: number;
	drift: number;
	burst: Burst;
}

/** The splashes where things go into the sea, and fireworks for a field goal */
export function createEffects(scene: THREE.Scene, glow: THREE.Texture, camera: THREE.Camera) {
	// The splash: droplets thrown up and out, falling back to the water
	const dropPositions = new Float32Array(DROPS * 3);
	for (let i = 0; i < DROPS; i++) dropPositions.set(PARKED, i * 3);
	const dropVelocities = new Float32Array(DROPS * 3);
	const drops = new THREE.Points(
		new THREE.BufferGeometry().setAttribute(
			'position',
			new THREE.BufferAttribute(dropPositions, 3)
		),
		new THREE.PointsMaterial({
			color: 0xf2f7fb,
			size: 3.2,
			map: glow,
			transparent: true,
			opacity: 0.9,
			depthWrite: false
		})
	);
	drops.frustumCulled = false;
	scene.add(drops);
	let nextDrop = 0;

	let wasMoving = false;
	function droplets(dt: number) {
		let moving = false;
		for (let n = 0; n < DROPS; n++) {
			const i = n * 3;
			if (dropPositions[i + 2] === PARKED[2]) continue;
			dropVelocities[i + 1]! -= 30 * dt;
			dropPositions[i]! += dropVelocities[i]! * dt;
			dropPositions[i + 1]! += dropVelocities[i + 1]! * dt;
			dropPositions[i + 2]! += dropVelocities[i + 2]! * dt;
			if (dropPositions[i + 1]! < 0) dropPositions.set(PARKED, i);
			moving = true;
		}
		// Only sent to the GPU again while there's a splash in the air
		if (moving || wasMoving) drops.geometry.attributes.position!.needsUpdate = true;
		wasMoving = moving;
	}

	const sparkPositions = new Float32Array(SPARKS * 3);
	for (let i = 0; i < SPARKS; i++) sparkPositions.set(PARKED, i * 3);
	const sparkVelocities = new Float32Array(SPARKS * 3);
	// Each spark keeps its colour and fades out, rather than darkening: the canvas is
	// see-through over the page's sky, where a dark spark would show as a black speck
	const sparkColors = new Float32Array(SPARKS * 4);
	const sparkTints = new Float32Array(SPARKS * 3);
	const sparkLife = new Float32Array(SPARKS);
	const sparks = new THREE.Points(
		new THREE.BufferGeometry()
			.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3))
			.setAttribute('color', new THREE.BufferAttribute(sparkColors, 4)),
		new THREE.PointsMaterial({
			size: 4,
			map: glow,
			vertexColors: true,
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending
		})
	);
	sparks.frustumCulled = false;
	scene.add(sparks);
	let nextSpark = 0;
	const shells: Shell[] = [];
	// Bursts set off by other bursts, and when
	const fuses: { at: number; from: THREE.Vector3; stars: Star[] }[] = [];
	// Seconds of fireworks so far, which stop while the scene isn't being drawn
	let clock = 0;
	// Fireworks face the viewer, so a flower or a flag can be made out
	camera.updateMatrixWorld();
	const facing = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
	camera.matrixWorld.extractBasis(...facing);
	let flagNext = Math.random() < 0.5;

	function spark(x: number, y: number, z: number, v: number[], tint: THREE.Color, life: number) {
		const n = nextSpark++ % SPARKS;
		sparkPositions.set([x, y, z], n * 3);
		sparkVelocities.set(v, n * 3);
		sparkTints.set([tint.r, tint.g, tint.b], n * 3);
		sparkLife[n] = life;
	}

	// Each shell climbs on a trail of sparks, slowing, and bursts near the top of its climb
	const trail = new THREE.Color(0xffd9a0);
	function shellsUp(dt: number) {
		clock += dt;
		for (const shell of [...shells]) {
			if (clock < shell.at) continue;
			shell.y += shell.rise * dt;
			shell.x += shell.drift * dt;
			shell.rise -= 30 * dt;
			spark(shell.x, shell.y, shell.z, [0, -2, 0], trail, 0.35);
			if (shell.rise >= 8) continue;
			shells.splice(shells.indexOf(shell), 1);
			const at = new THREE.Vector3(shell.x, shell.y, shell.z);
			burst(at, shell.burst.stars);
			for (const { after, x, y, stars } of shell.burst.next ?? []) {
				// Where the star that sets it off has got to by then
				const far = 1 - Math.exp(-DRAG * after);
				const from = at
					.clone()
					.addScaledVector(facing[0], x * far)
					.addScaledVector(facing[1], y * far);
				fuses.push({ at: clock + after, from, stars });
			}
		}
		for (const fuse of [...fuses]) {
			if (clock < fuse.at) continue;
			fuses.splice(fuses.indexOf(fuse), 1);
			burst(fuse.from, fuse.stars);
		}
	}

	const tint = new THREE.Color();
	const thrown = new THREE.Vector3();
	function burst(at: THREE.Vector3, stars: Star[]) {
		for (const star of stars) {
			// As fast as will have it slow to a stop where it belongs
			thrown
				.set(0, 0, 0)
				.addScaledVector(facing[0], star.x * DRAG)
				.addScaledVector(facing[1], star.y * DRAG)
				.addScaledVector(facing[2], star.z * DRAG);
			spark(at.x, at.y, at.z, thrown.toArray(), tint.set(star.tint), star.life);
		}
	}

	let wasBurning = false;
	function fireworks(dt: number) {
		shellsUp(dt);
		let burning = false;
		const drag = Math.exp(-dt * DRAG);
		for (let n = 0; n < SPARKS; n++) {
			const i = n * 3;
			if (sparkLife[n]! <= 0) continue;
			sparkLife[n]! -= dt;
			sparkVelocities[i]! *= drag;
			sparkVelocities[i + 1]! = sparkVelocities[i + 1]! * drag - 9 * dt;
			sparkVelocities[i + 2]! *= drag;
			sparkPositions[i]! += sparkVelocities[i]! * dt;
			sparkPositions[i + 1]! += sparkVelocities[i + 1]! * dt;
			sparkPositions[i + 2]! += sparkVelocities[i + 2]! * dt;
			const glowing = Math.max(0, Math.min(1, sparkLife[n]!));
			sparkColors[n * 4] = sparkTints[i]!;
			sparkColors[n * 4 + 1] = sparkTints[i + 1]!;
			sparkColors[n * 4 + 2] = sparkTints[i + 2]!;
			sparkColors[n * 4 + 3] = glowing;
			if (sparkLife[n]! <= 0) sparkPositions.set(PARKED, i);
			burning = true;
		}
		// Only sent to the GPU again while there are sparks in the air
		if (burning || wasBurning) {
			sparks.geometry.attributes.position!.needsUpdate = true;
			sparks.geometry.attributes.color!.needsUpdate = true;
		}
		wasBurning = burning;
	}

	return {
		/** Droplets thrown up from the water where something's gone in, as hard as `strength` */
		spray(at: THREE.Vector3, strength: number, count = 120, height = 0.3) {
			for (let i = 0; i < count; i++) {
				const n = nextDrop++ % DROPS;
				const angle = Math.random() * Math.PI * 2;
				const out = (3 + Math.random() * 9) * strength;
				dropPositions.set(
					[at.x + Math.cos(angle) * 1.5, height, at.z + Math.sin(angle) * 1.5],
					n * 3
				);
				dropVelocities.set(
					[Math.cos(angle) * out, (10 + Math.random() * 18) * strength, Math.sin(angle) * out],
					n * 3
				);
			}
		},

		/**
		 * Shells going up from the water all around the pylon at x, a few at a time, and to
		 * finish, above the rest, a bunga raya or the Malaysian flag, turn about
		 */
		celebrate(x: number) {
			for (let k = 0; k < 11; k++) {
				shells.push({
					at: clock + k * 0.22 + Math.random() * 0.15,
					x: x + (Math.random() - 0.5) * 340,
					y: 0,
					z: -60 + Math.random() * 90,
					rise: 62 + Math.random() * 26,
					drift: (Math.random() - 0.5) * 8,
					burst: anyBurst()
				});
			}
			shells.push({
				at: clock + 3.6,
				x,
				y: 0,
				// In front of the pylon, and clear of its cables
				z: 40,
				rise: 84,
				drift: 0,
				burst: flagNext ? jalurGemilang() : bungaRaya()
			});
			flagNext = !flagNext;
		},

		update(dt: number) {
			droplets(dt);
			fireworks(dt);
		}
	};
}

export type Effects = ReturnType<typeof createEffects>;
