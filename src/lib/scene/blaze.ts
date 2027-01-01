import * as THREE from 'three';

/** Something smoking, where it's coming from, and how thick the smoke and fierce the fire, 0 to 1 */
export interface Source {
	at: readonly [x: number, y: number, z: number];
	smoke: number;
	fire: number;
}

/** Soft puffs, each its own size and colour, fading in and out as it drifts up */
function createPuffs(
	scene: THREE.Scene,
	map: THREE.Texture,
	count: number,
	blending: THREE.Blending
) {
	const positions = new Float32Array(count * 3);
	const colours = new Float32Array(count * 4);
	const sizes = new Float32Array(count);
	const puffs = Array.from({ length: count }, () => ({
		age: 1,
		life: 0,
		velocity: [0, 0, 0],
		from: 0,
		to: 0,
		alpha: 0
	}));
	const geometry = new THREE.BufferGeometry()
		.setAttribute('position', new THREE.BufferAttribute(positions, 3))
		.setAttribute('color', new THREE.BufferAttribute(colours, 4))
		.setAttribute('puff', new THREE.BufferAttribute(sizes, 1));
	const material = new THREE.PointsMaterial({
		map,
		vertexColors: true,
		transparent: true,
		depthWrite: false,
		blending
	});
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader
			.replace('uniform float size;', 'uniform float size;\nattribute float puff;')
			.replace('gl_PointSize = size;', 'gl_PointSize = size * puff;');
	};
	const points = new THREE.Points(geometry, material);
	points.frustumCulled = false;
	points.visible = false;
	scene.add(points);
	let next = 0;

	return {
		material,
		add(
			at: readonly number[],
			velocity: number[],
			colour: THREE.Color,
			{ from, to, alpha, life }: { from: number; to: number; alpha: number; life: number }
		) {
			const n = next++ % count;
			positions.set(at, n * 3);
			colours.set([colour.r, colour.g, colour.b, 0], n * 4);
			puffs[n] = { age: 0, life, velocity, from, to, alpha };
		},
		update(dt: number) {
			points.visible = false;
			for (const [n, puff] of puffs.entries()) {
				if (puff.age >= puff.life) continue;
				puff.age += dt;
				const t = Math.min(1, puff.age / puff.life);
				for (let k = 0; k < 3; k++) positions[n * 3 + k]! += puff.velocity[k]! * dt;
				sizes[n] = puff.from + (puff.to - puff.from) * Math.sqrt(t);
				colours[n * 4 + 3] = puff.alpha * Math.min(1, t * 6) * (1 - t);
				points.visible = true;
			}
			if (!points.visible) return;
			for (const name of ['position', 'color', 'puff'])
				geometry.attributes[name]!.needsUpdate = true;
		}
	};
}

const SOOT = new THREE.Color(0x26262a);
const HAZE = new THREE.Color(0x6c7076);
const FLAMES = [0xff5a14, 0xff8a1e, 0xffc23c].map((tint) => new THREE.Color(tint));
// Puffs a second, at the thickest and the fiercest
const SMOKE_RATE = 16;
const FIRE_RATE = 42;

/** The smoke and flames off a crash: grey from under a bonnet, or black from a fire */
export function createBlaze(scene: THREE.Scene, glow: THREE.Texture) {
	const smoke = createPuffs(scene, glow, 120, THREE.NormalBlending);
	const flames = createPuffs(scene, glow, 120, THREE.AdditiveBlending);
	const colour = new THREE.Color();
	let smokeOwed = 0;
	let fireOwed = 0;
	const off = (by: number) => (Math.random() - 0.5) * by;

	return {
		/** `dt` real seconds on, with whatever's burning now; what's in the air drifts off without it */
		update(dt: number, source: Source | null) {
			if (source) {
				const [x, y, z] = source.at;
				smokeOwed += dt * SMOKE_RATE * source.smoke;
				for (; smokeOwed >= 1; smokeOwed--) {
					colour.copy(HAZE).lerp(SOOT, Math.min(1, source.fire * 1.5));
					smoke.add(
						[x + off(1), y + source.fire * 1.5, z + off(1)],
						// Off on the breeze
						[2.5 + off(2), 5 + Math.random() * 3, off(1.5)],
						colour,
						{ from: 4, to: 20, alpha: 0.3 + 0.3 * source.fire, life: 2.5 + Math.random() * 2 }
					);
				}
				fireOwed += dt * FIRE_RATE * source.fire;
				for (; fireOwed >= 1; fireOwed--) {
					flames.add(
						[x + off(1.6), y, z + off(1.3)],
						[0.6 + off(1), 3 + Math.random() * 4, off(0.6)],
						FLAMES[Math.floor(Math.random() * FLAMES.length)]!,
						{ from: 10, to: 3, alpha: 0.9, life: 0.4 + Math.random() * 0.5 }
					);
					// And now and then the glow around them, or at night it's lost among the headlights
					if (Math.random() < 0.15)
						flames.add([x, y + 1.5, z], [0, 1, 0], FLAMES[0]!, {
							from: 40,
							to: 34,
							alpha: 0.35,
							life: 0.7
						});
				}
			}
			smoke.update(dt);
			flames.update(dt);
		},

		/** Smoke has only the daylight to be seen by, so it darkens as the lamps come on */
		light(level: number) {
			smoke.material.color.setScalar(1 - 0.75 * level);
		}
	};
}
