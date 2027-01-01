import * as THREE from 'three';
import type { Phase } from '../sky.js';
import { LEG_Z, PYLON_HEIGHT, PYLONS, SPIRE, deckY, overDeck } from './layout.js';
import { acrossScreen, downScreen } from './screen.js';

/** What the sea's set in through the day */
const INKS: Record<Phase, string> = {
	night: '#6fd0ff',
	dawn: '#ffd2b8',
	day: '#063f73',
	dusk: '#ffc58f'
};
const RAMP = ' .,-~~=';
const CELL_W = 9;
const CELL_H = 15;
const LEVELS = 4;
const RIPPLE_LIFE = 2.8;
// The order the ripples' pixels drop out in as a ripple fades
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const waves = (x: number, z: number, t: number) =>
	Math.sin(x * 0.045 + t * 1.1 + Math.sin(z * 0.03) * 2) * 0.5 +
	Math.sin(z * 0.08 - t * 0.8 + x * 0.012) * 0.35 +
	Math.sin((x + z) * 0.11 + t * 1.7) * 0.15;

// A colour as it's written, from 0 to 1, for a canvas that isn't tone mapped
const rgb = (colour: string) => {
	const { r, g, b } = new THREE.Color(colour).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
	return new THREE.Vector3(r, g, b);
};

/**
 * The sea, set in type: a grid of characters, each picked by the height of the waves at the
 * spot in the strait it covers, so it lies in the same perspective as the bridge and fades into
 * the page's sky towards the horizon. By night the lamps are mirrored in it as warm streaks
 */
export function createSea(camera: THREE.PerspectiveCamera, lampHeads: number[]) {
	// The characters, side by side, drawn once at the screen's resolution
	const type = document.createElement('canvas');
	const glyphs = new THREE.CanvasTexture(type);
	glyphs.flipY = false;
	glyphs.generateMipmaps = false;
	glyphs.minFilter = THREE.LinearFilter;
	// For each cell, its character, how strong it is, and whether a lamp is mirrored in it
	let written = new THREE.DataTexture(new Uint8Array(4), 1, 1);
	// The ripples and twinkles, in coarse pixels, as red, green, blue and alpha
	let marks = new THREE.DataTexture(new Uint8Array(4), 1, 1);
	let marked = false;
	/** What src/lib/scene/mist.ts draws the sea with */
	const uniforms = {
		cells: { value: written },
		glyphs: { value: glyphs },
		marks: { value: marks },
		size: { value: new THREE.Vector2(1, 1) },
		cell: { value: new THREE.Vector2(CELL_W, CELL_H) },
		grid: { value: new THREE.Vector2(1, 1) },
		ramp: { value: RAMP.length },
		dots: { value: new THREE.Vector2(1, 1) },
		speck: { value: 1 },
		ink: { value: new THREE.Vector3(1, 1, 1) },
		lamplight: { value: rgb('#ffd08a') }
	};
	const ray = new THREE.Raycaster();
	const surface = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const hit = new THREE.Vector3();
	const ndc = new THREE.Vector2();
	const projected = new THREE.Vector3();
	let width = 0;
	// How far the sea's canvas reaches out past the scene's left, to the window's
	let left = 0;
	let height = 0;
	// The ripples' pixels, as near the weight of the type's strokes as whole screen pixels allow
	let pixel = 1.5;
	// The bridge's shadow on the sea, cast from the sun, and whether the sea's ink is dark
	// (so shade is denser type) or light (so shade is sparser)
	const sunward = new THREE.Vector3(0, 1, 0);
	let shade = 0;
	let darkInk = false;
	function shadowed(x: number, z: number) {
		if (!shade) return false;
		// Up towards the sun from this bit of sea, to the height of the deck there
		let t = deckY(x) / sunward.y;
		for (let i = 0; i < 2; i++) t = deckY(x + sunward.x * t) / sunward.y;
		if (overDeck({ x: x + sunward.x * t, z: z + sunward.z * t })) return true;
		// And the pylons' legs, which throw long shadows when the sun is low
		for (const px of PYLONS) {
			for (const lz of [-LEG_Z, LEG_Z]) {
				const h = Math.hypot(sunward.x, sunward.z) || 1;
				const along = ((px - x) * sunward.x + (lz - z) * sunward.z) / (h * h);
				if (along < 0 || along * sunward.y > PYLON_HEIGHT + SPIRE) continue;
				const off = Math.hypot(x + sunward.x * along - px, z + sunward.z * along - lz);
				if (off < 2.2) return true;
			}
		}
		return false;
	}
	const splashes: { x: number; z: number; at: number }[] = [];
	// The twinkle a car leaves as it vanishes into the far sky
	const twinkles: { x: number; y: number; at: number }[] = [];
	// Plain, not reactive: only the render loop reads it
	const glints = new Set<number>();

	// Which cells the lamps' reflections fall in: a short streak below each lamp's mirror
	// image, on the near side of the deck
	function reflect() {
		glints.clear();
		const cols = Math.ceil(width / CELL_W);
		for (let i = 0; i < lampHeads.length; i += 3) {
			const [x, y, z] = [lampHeads[i]!, lampHeads[i + 1]!, lampHeads[i + 2]!];
			if (z < 0) continue;
			projected.set(x, -y, z).project(camera);
			if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
			const col = Math.floor(acrossScreen(projected.x, width) / CELL_W);
			const end = Math.floor(downScreen(projected.y, height) / CELL_H);
			projected.set(x, 0, z).project(camera);
			const start = Math.floor(downScreen(projected.y, height) / CELL_H);
			for (let row = start; row <= end + 1; row++) glints.add(row * cols + col);
		}
	}

	// Where each character cell of the sea meets the water, how faint it is there and whether
	// it's in the bridge's shadow. The camera never moves, so this is worked out once for
	// the size of the scene, and the shadows again when the sun moves
	const cells = {
		cols: 0,
		rows: 0,
		x: new Float32Array(0),
		z: new Float32Array(0),
		level: new Int8Array(0),
		shade: new Uint8Array(0)
	};
	function measure() {
		cells.cols = Math.ceil(width / CELL_W);
		cells.rows = Math.ceil(height / CELL_H);
		const count = cells.cols * cells.rows;
		cells.x = new Float32Array(count);
		cells.z = new Float32Array(count);
		cells.level = new Int8Array(count).fill(-1);
		cells.shade = new Uint8Array(count);
		for (let row = 0; row < cells.rows; row++) {
			ndc.y = 1 - (((row + 0.5) * CELL_H) / height) * 2;
			for (let col = 0; col < cells.cols; col++) {
				ndc.x = ((col + 0.5) * CELL_W * 2) / width - 1;
				ray.setFromCamera(ndc, camera);
				if (!ray.ray.intersectPlane(surface, hit)) continue;
				const c = row * cells.cols + col;
				cells.x[c] = hit.x;
				cells.z[c] = hit.z;
				// Fainter with distance, and gone well before the horizon, so the far sea
				// doesn't crowd the pylons
				const fade = Math.max(0, 1 - hit.distanceTo(camera.position) / 2600);
				cells.level[c] = Math.ceil(fade ** 3 * LEVELS);
			}
		}
		shadeCells();
	}
	function shadeCells() {
		for (let c = 0; c < cells.level.length; c++) {
			cells.shade[c] = cells.level[c]! > 0 && shadowed(cells.x[c]!, cells.z[c]!) ? 1 : 0;
		}
	}

	// One of the marks' pixels, in `colour` laid over whatever's there already
	function dot(gx: number, gy: number, colour: THREE.Vector3, alpha: number) {
		const { width: across, height: down } = marks.image;
		if (gx < 0 || gy < 0 || gx >= across || gy >= down) return;
		const data = marks.image.data as Uint8Array;
		const i = (gy * across + gx) * 4;
		const under = (data[i + 3]! / 255) * (1 - alpha);
		const total = alpha + under;
		data[i] = (colour.x * 255 * alpha + data[i]! * under) / total;
		data[i + 1] = (colour.y * 255 * alpha + data[i + 1]! * under) / total;
		data[i + 2] = (colour.z * 255 * alpha + data[i + 2]! * under) / total;
		data[i + 3] = total * 255;
	}

	// One ring of pixels on the water, radius r about (x, z), in `colour`, as strong as
	// `alpha` where the type around it is at its strongest and fainter where it fades, with
	// fewer of its pixels left the less of it there is
	const drawn = new Set<number>();
	function ring(
		x: number,
		z: number,
		r: number,
		left: number,
		colour: THREE.Vector3,
		alpha: number
	) {
		drawn.clear();
		// Points enough to leave no gaps for its size on screen, and no more: with a whole
		// swipe of cars in the water there are hundreds of rings
		const zoom = camera.projectionMatrix.elements[5]!;
		const scale = (height * zoom) / 2 / camera.position.distanceTo(hit.set(x, 0, z));
		const points = Math.min(480, Math.ceil((Math.PI * 2.6 * r * scale) / pixel));
		for (let a = 0; a < points; a++) {
			const angle = (a / points) * Math.PI * 2;
			projected.set(x + Math.cos(angle) * r, 0, z + Math.sin(angle) * r).project(camera);
			const gx = Math.floor(acrossScreen(projected.x, width) / pixel);
			const gy = Math.floor(downScreen(projected.y, height) / pixel);
			const key = gy * 65536 + gx;
			if (drawn.has(key) || BAYER[(gy & 3) * 4 + (gx & 3)]! / 16 >= left * left * 1.4) continue;
			drawn.add(key);
			const cell =
				Math.floor((gy * pixel) / CELL_H) * cells.cols + Math.floor((gx * pixel) / CELL_W);
			dot(gx, gy, colour, (Math.max(1, cells.level[cell] ?? 1) / LEVELS) * alpha);
		}
	}

	// A small four-pointed star, turning, that glints and is gone: a far-off thing, never
	// brighter than the stars around it would allow
	const white = new THREE.Vector3(1, 1, 1);
	function star(x: number, y: number, age: number) {
		const glint = Math.sin((age / 0.8) * Math.PI);
		const size = (10 * glint) / pixel;
		const [cos, sin] = [Math.cos(age * 2), Math.sin(age * 2)];
		const reach = Math.ceil(size);
		for (let dy = -reach; dy <= reach; dy++) {
			for (let dx = -reach; dx <= reach; dx++) {
				const u = Math.abs(dx * cos + dy * sin);
				const v = Math.abs(dy * cos - dx * sin);
				if (Math.sqrt(u) + Math.sqrt(v) > Math.sqrt(size)) continue;
				dot(Math.floor(x / pixel) + dx, Math.floor(y / pixel) + dy, white, 0.8 * glint);
			}
		}
	}

	return {
		uniforms,

		/**
		 * Sized to w by h CSS pixels, once the camera has been, reaching `out` of them past the
		 * scene's left
		 */
		resize(w: number, h: number, ratio: number, out = 0) {
			width = w;
			left = out;
			height = h;
			pixel = Math.max(1, Math.round(1.5 * ratio)) / ratio;
			type.width = Math.ceil(CELL_W * RAMP.length * ratio);
			type.height = Math.ceil(CELL_H * ratio);
			const ink = type.getContext('2d')!;
			ink.scale(type.width / (CELL_W * RAMP.length), type.height / CELL_H);
			// Plex Mono is 0.6em wide, so each character fills one cell
			ink.font = `${CELL_W / 0.6}px 'IBM Plex Mono', ui-monospace, monospace`;
			ink.textBaseline = 'middle';
			ink.fillStyle = '#fff';
			ink.fillText(RAMP, 0, CELL_H / 2);
			// Set aside afresh, at their new sizes
			glyphs.dispose();
			glyphs.needsUpdate = true;
			const sheet = (old: THREE.DataTexture, across: number, down: number) => {
				old.dispose();
				const texture = new THREE.DataTexture(new Uint8Array(across * down * 4), across, down);
				texture.needsUpdate = true;
				return texture;
			};
			measure();
			reflect();
			uniforms.cells.value = written = sheet(written, cells.cols, cells.rows);
			uniforms.grid.value.set(cells.cols, cells.rows);
			const dots = [Math.ceil(w / pixel), Math.ceil(h / pixel)] as const;
			uniforms.marks.value = marks = sheet(marks, ...dots);
			uniforms.dots.value.set(...dots);
			uniforms.speck.value = pixel;
			uniforms.size.value.set(w, h);
		},

		/** In the ink for the time of day */
		light(phase: Phase) {
			uniforms.ink.value.copy(rgb(INKS[phase]));
			darkInk = new THREE.Color(INKS[phase]).getHSL({ h: 0, s: 0, l: 0 }).l < 0.5;
		},

		/**
		 * In the bridge's shadow from the sun shining from `towards`, as strongly as `strength`, 0
		 * for none. Too slow to work out every frame
		 */
		shadow(towards: THREE.Vector3, strength: number) {
			sunward.copy(towards);
			shade = strength;
			shadeCells();
		},

		/** Rings spreading out from (x, z) on the water */
		splash(x: number, z: number, at: number) {
			splashes.push({ x, z, at });
		},

		/** A glint at (x, y) on screen, where something vanished into the sky */
		twinkle(x: number, y: number, at: number) {
			twinkles.push({ x: x + left, y, at });
		},

		/** The sea at t, its lamps' reflections as bright as `lamps` */
		draw(t: number, lamps: number) {
			const seconds = performance.now() / 1000;
			while (splashes[0] && seconds - splashes[0].at > RIPPLE_LIFE + 1) splashes.shift();
			const lit = lamps > 0.3;
			const data = written.image.data as Uint8Array;
			for (let c = 0; c < cells.level.length; c++) {
				const level = cells.level[c]!;
				const i = c * 4;
				data[i] = data[i + 1] = data[i + 2] = 0;
				const mirrored = lit && glints.has(c);
				if (level < 0 || (!level && !mirrored)) continue;
				if (!mirrored && cells.shade[c]) {
					// In the bridge's shadow the sea reads darker: solid type on a light sea,
					// none at all on a dark one
					if (darkInk) {
						data[i] = RAMP.length - 1;
						data[i + 1] = 0.85 * 255;
					}
					continue;
				}
				const v = (waves(cells.x[c]!, cells.z[c]!, t) + 1) / 2;
				const char = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length));
				if (mirrored) {
					data[i] = char || RAMP.indexOf('-');
					data[i + 1] = lamps * 255;
					data[i + 2] = 255;
				} else {
					data[i] = char;
					data[i + 1] = (level / LEVELS) * 0.85 * 255;
				}
			}
			written.needsUpdate = true;

			while (twinkles[0] && seconds - twinkles[0].at > 0.8) twinkles.shift();
			// Nothing on the water, and nothing left from the last frame to wipe away
			const marking = splashes.length > 0 || twinkles.length > 0;
			if (!marking && !marked) return;
			marked = marking;
			(marks.image.data as Uint8Array).fill(0);
			marks.needsUpdate = true;
			for (const twinkle of twinkles) star(twinkle.x, twinkle.y, seconds - twinkle.at);

			// Rings spreading out across the water from anything that's gone in, a few to each,
			// set in coarse pixels like the type is set in cells, and fading by dropping pixels
			// in a dither rather than by turning translucent. Like a real ripple each is seen by
			// the light it catches: a pale line along its crest, lamplight by night, and on a
			// light sea a fainter dark one in the trough just inside
			const crest = lit ? uniforms.lamplight.value : white;
			const trough = uniforms.ink.value;
			for (const splash of splashes) {
				for (let k = 0; k < 3; k++) {
					const age = seconds - splash.at - k * 0.35;
					if (age <= 0 || age > RIPPLE_LIFE) continue;
					const left = 1 - age / RIPPLE_LIFE;
					const r = 2.5 + age * 9;
					ring(splash.x, splash.z, r, left, crest, 0.55);
					if (darkInk && r > 3) ring(splash.x, splash.z, r - 1.6, left, trough, 0.18);
				}
			}
		},

		dispose() {
			glyphs.dispose();
			written.dispose();
			marks.dispose();
		}
	};
}

export type Sea = ReturnType<typeof createSea>;
