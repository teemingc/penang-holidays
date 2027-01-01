import * as THREE from 'three';
import { hash } from './layout.js';
import type { Sea } from './sea.js';

// The layer the sky's own things are on, the sun, moon, stars and hills: drawn into the mist,
// apart from the bridge
export const SKY_LAYER = 1;

// A quad over the whole canvas, in clip space, whatever camera it's drawn with; moved and
// scaled, it covers part of it
const quad = (material: THREE.ShaderMaterial) => {
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
	mesh.frustumCulled = false;
	return new THREE.Scene().add(mesh);
};

const VERTEX = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = modelMatrix * vec4(position.xy, 0.0, 1.0);
	}
`;

// Value noise, summed over octaves, for the mist
const NOISE = /* glsl */ `
	float hash(vec2 p) {
		return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
	}
	float noise(vec2 p) {
		vec2 i = floor(p);
		vec2 f = fract(p);
		vec2 u = f * f * (3.0 - 2.0 * f);
		return mix(
			mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
			mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
			u.y
		);
	}
	float fbm(vec2 p) {
		float v = 0.0;
		float a = 0.5;
		for (int i = 0; i < 5; i++) {
			v += a * noise(p);
			p = p * 2.03 + vec2(1.7, 9.2);
			a *= 0.5;
		}
		return v;
	}
`;

// The sky's colour, `down` of the way down the canvas and `x` across it, but for the sun's
// path; written once more, for the type, in `colourAt` below
const GRADIENT = /* glsl */ `
	vec3 sky(float down, float x) {
		float y = down * height;
		// Warmest towards the sun: away from it, through twilight, the horizon is pinker, nearer
		// the band above it
		float near = exp(-pow((x - sunX) / 0.55, 2.0));
		vec3 low = mix(mix(horizon, mid, 0.4 * warmth), horizon, near);
		vec3 colour;
		if (y < line) {
			float t = y / max(line, 1.0);
			colour = t < 0.55
				? mix(top, mid, smoothstep(0.0, 0.55, t))
				: mix(mid, low, smoothstep(0.55, 1.0, t));
		} else {
			colour = mix(low, sea, smoothstep(0.0, scene * 0.9, y - line));
		}
		// Brightest along the horizon itself, the glow rising a little way above it and
		// spreading further below, into the haze over the water, but never reaching the very
		// top, the page's own colour
		float off = y - line;
		float glow = exp(-pow(off / (scene * (off < 0.0 ? 0.3 : 0.4)), 2.0));
		glow *= smoothstep(0.0, 160.0, y) * mix(0.7, 1.15, near);
		// paler towards white by day, but after dark only ever the horizon's own colour
		return mix(colour, mix(low, vec3(1.0), 0.4 * glowing * glowing), glow * 0.85 * glowing);
	}
`;

/**
 * The sky, from its top at the top of the canvas through a band of colour to the horizon,
 * where the sea meets it, and below that the water, darker, on down the page. Warmest towards
 * where the sun is, and brightest along the horizon, so the bridge stands against it; with
 * the sun ahead and low, a path of gold across the water beneath it. Written straight to the
 * canvas in the page's colours, so it isn't tone mapped, and dithered, so its long, dark
 * gradients don't band. `colourAt` below works out the same, for the type
 */
const SKY = /* glsl */ `
	uniform vec3 top;
	uniform vec3 mid;
	uniform vec3 horizon;
	uniform vec3 sea;
	// Where the sea meets the sky, from the top of the canvas, the canvas's height and width,
	// and how high the scene is, all in CSS pixels
	uniform float line;
	uniform float height;
	uniform float wide;
	uniform float scene;
	// Across the canvas, from 0 to 1, where the sun is, or would be off either side; how much
	// it colours the sky, through twilight; and how far ahead of the camera it is, for its path
	uniform float sunX;
	uniform float warmth;
	uniform float ahead;
	// How strongly the horizon glows, and how pale, less after dark
	uniform float glowing;
	varying vec2 vUv;
	${NOISE}
	${GRADIENT}
	void main() {
		vec3 colour = sky(1.0 - vUv.y, vUv.x);
		// The sun's path across the water, when it's low ahead
		float off = (1.0 - vUv.y) * height - line;
		if (off > 0.0 && ahead > 0.0) {
			float path = exp(-pow((vUv.x - sunX) * wide / (scene * 0.06 + off * 0.12), 2.0));
			path *= smoothstep(0.0, 12.0, off) * exp(-off / (scene * 0.6));
			// gone by the foot of this canvas, where the one below it has no path to carry on
			path *= 1.0 - smoothstep(0.5, 1.0, off / (height - line));
			colour = mix(colour, mix(horizon, vec3(1.0, 0.86, 0.58), 0.5), path * ahead * warmth * 0.7);
		}
		colour += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
		gl_FragColor = vec4(colour, 1.0);
	}
`;

/**
 * The sea set in type, and the marks on it, thinning out raggedly across the lower part of it,
 * as the sky's colour runs on below it down the page. Each character is looked up by the cell
 * it's in, so only which character goes where is sent to the GPU each frame, not a picture of
 * them all
 */
const SEA = /* glsl */ `
	uniform sampler2D cells;
	uniform sampler2D glyphs;
	uniform sampler2D marks;
	// The sea and a character of it, in CSS pixels, and how many characters fit across and down
	uniform vec2 size;
	uniform vec2 cell;
	uniform vec2 grid;
	// How many characters there are to pick from
	uniform float ramp;
	// The pixels of the marks, across and down, and how many CSS pixels wide each is
	uniform vec2 dots;
	uniform float speck;
	uniform vec3 ink;
	uniform vec3 lamplight;
	varying vec2 vUv;
	${NOISE}
	void main() {
		vec2 at = vec2(vUv.x, 1.0 - vUv.y) * size;
		// Which character, how strong, and whether it's lit by a lamp
		vec4 here = texture2D(cells, (floor(at / cell) + 0.5) / grid);
		vec2 within = fract(at / cell);
		float glyph = floor(here.r * 255.0 + 0.5);
		float type = texture2D(glyphs, vec2((glyph + within.x) / ramp, within.y)).a * here.g;
		vec4 mark = texture2D(marks, (floor(at / speck) + 0.5) / dots);
		float alpha = mark.a + type * (1.0 - mark.a);
		if (alpha < 0.002) discard;
		vec3 colour = mix(ink, lamplight, here.b);
		colour = (mark.rgb * mark.a + colour * type * (1.0 - mark.a)) / alpha;
		float ragged = (fbm(vec2(vUv.x * 9.0, vUv.y * 3.0)) - 0.5) * 0.25;
		gl_FragColor = vec4(colour, alpha * smoothstep(0.0, 0.45, vUv.y + ragged));
	}
`;

// The foot of the page fades into the page's own colour over this many CSS pixels, where a
// browser takes the colour of its bars and its overscroll from it
const FOOT = 160;
// How much of the sky's colour is left, `up` CSS pixels above the foot
const misted = (up: number) => {
	const f = Math.min(1, Math.max(0, up / FOOT));
	return f * f * f * (f * (f * 6 - 15) + 10);
};
// CSS pixels to each pixel of the water running on down the page: it's one colour all over and
// its edge is soft
const COARSE = 8;

const flat = new THREE.Camera();

/** The sky's colours, from 0 to 255 */
export interface Colours {
	top: number[];
	mid: number[];
	horizon: number[];
	sea: number[];
}

/**
 * The sky and the sea, on a canvas of their own beneath the bridge's: the sky's colours, the
 * sun, moon, stars and hills drawn through `camera`, and the sea set in type. Below the sea the
 * water runs on down to the foot of the page on `depths`, a canvas of its own that's only drawn
 * when its colour or the page's size changes: a long page is many times the size of the scene,
 * and drawing all of it every frame was most of the work of a frame
 */
export function createMist(
	canvas: HTMLCanvasElement,
	depths: HTMLCanvasElement,
	scene: THREE.Scene,
	camera: THREE.Camera,
	sea: Sea
) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.autoClear = false;
	renderer.setClearColor(0x000000, 0);
	const water = depths.getContext('2d')!;
	// How far down the page the foot of it is, from the top of the canvas
	let foot = 1;

	const sky = new THREE.ShaderMaterial({
		vertexShader: VERTEX,
		fragmentShader: SKY,
		uniforms: {
			top: { value: new THREE.Vector3() },
			mid: { value: new THREE.Vector3() },
			horizon: { value: new THREE.Vector3() },
			sea: { value: new THREE.Vector3() },
			line: { value: 0 },
			height: { value: 1 },
			wide: { value: 1 },
			scene: { value: 1 },
			sunX: { value: 0.5 },
			warmth: { value: 0 },
			ahead: { value: 0 },
			glowing: { value: 1 }
		},
		depthTest: false,
		depthWrite: false
	});
	const skyScene = quad(sky);

	const seaScene = quad(
		new THREE.ShaderMaterial({
			vertexShader: VERTEX,
			fragmentShader: SEA,
			uniforms: sea.uniforms,
			transparent: true,
			depthTest: false,
			depthWrite: false
		})
	);
	const seaQuad = seaScene.children[0]!;

	// The water, one colour all the way down, and misting out across the foot, its edge rising
	// and falling in broad swells, so it never runs straight across
	function deepen() {
		const { width, height } = depths;
		if (!width || !height) return;
		const [r, g, b] = (sky.uniforms.sea!.value as THREE.Vector3).toArray().map((c) => c * 255);
		water.clearRect(0, 0, width, height);
		water.fillStyle = `rgb(${r} ${g} ${b})`;
		water.fillRect(0, 0, width, height);
		const rows = Math.min(height, Math.ceil((FOOT * 1.6) / COARSE));
		const band = water.createImageData(width, rows);
		for (let x = 0; x < width; x++) {
			const p = (((x - width / 2) * COARSE) / 800) * 0.9 + 3.1;
			const i = Math.floor(p);
			const along = THREE.MathUtils.smoothstep(p - i, 0, 1);
			const swell = THREE.MathUtils.lerp(hash(i, 0), hash(i + 1, 0), along);
			const edge = FOOT * 0.6 * THREE.MathUtils.smoothstep(swell, 0.15, 0.85);
			for (let y = 0; y < rows; y++) {
				const left = misted((rows - y - 0.5) * COARSE - edge);
				band.data.set([r!, g!, b!, 255 * left], (y * width + x) * 4);
			}
		}
		water.putImageData(band, 0, height - rows);
	}

	return {
		/**
		 * `width` CSS pixels wide, at `ratio` pixels to each, the sea `top` of them down and
		 * `below` of them high, the horizon `line` of them down, and the foot of the page `page`
		 * of them down. Returns how high the canvas is
		 */
		resize(width: number, page: number, top: number, below: number, ratio: number, line: number) {
			// By a scene's height below the horizon the sky has turned the one colour of the water
			const height = Math.ceil(Math.min(page, Math.max(top, line) + below));
			foot = page;
			renderer.setPixelRatio(ratio);
			renderer.setSize(width, height);
			sky.uniforms.line!.value = line;
			sky.uniforms.height!.value = height;
			sky.uniforms.wide!.value = width;
			sky.uniforms.scene!.value = below;
			const share = below / height;
			seaQuad.scale.y = share;
			seaQuad.position.y = 1 - (2 * top + below) / height;
			seaQuad.updateMatrixWorld();
			// Over the last pixel of the canvas, so there's never a gap between the two
			const rest = Math.max(0, page - height + 1);
			depths.width = Math.ceil(width / COARSE);
			depths.height = Math.ceil(rest / COARSE);
			depths.style.width = `${width}px`;
			depths.style.height = `${rest}px`;
			deepen();
			return height;
		},

		/** The sky's colours, top and horizon, from 0 to 255, and the exposure the scene's lit at */
		light(colours: Colours, exposure: number) {
			for (const name of ['top', 'mid', 'horizon', 'sea'] as const) {
				const [r, g, b] = colours[name];
				sky.uniforms[name]!.value.set(r! / 255, g! / 255, b! / 255);
			}
			renderer.toneMappingExposure = exposure;
			deepen();
		},

		/**
		 * Where the sun is across the canvas, from 0 to 1, or beyond either side; how much it
		 * colours the sky, from 0 to 1; how far ahead of the camera it is, from 0 to 1; and how
		 * strongly the horizon glows, from 0 to 1
		 */
		sun(x: number, warmth: number, ahead: number, glowing = 1) {
			sky.uniforms.glowing!.value = glowing;
			sky.uniforms.sunX!.value = x;
			sky.uniforms.warmth!.value = warmth;
			sky.uniforms.ahead!.value = ahead;
		},

		/**
		 * The sky's colour, from 0 to 255, `y` CSS pixels down the page from the canvas's top in the middle of it,
		 * as the sky's shader and the mist over it work it out, if without the mist's swells
		 */
		colourAt(y: number): number[] {
			const u = sky.uniforms;
			const get = (name: string) => (u[name]!.value as THREE.Vector3).toArray();
			const [top, mid, horizon, sea] = ['top', 'mid', 'horizon', 'sea'].map(get) as number[][];
			const line = u.line!.value as number;
			const scene = u.scene!.value as number;
			const near = Math.exp(-(((0.5 - (u.sunX!.value as number)) / 0.55) ** 2));
			const mixed = (a: number[], b: number[], t: number) => a.map((c, i) => c + (b[i]! - c) * t);
			const step = (from: number, to: number, x: number) => {
				const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
				return t * t * (3 - 2 * t);
			};
			const low = mixed(mixed(horizon!, mid!, 0.4 * (u.warmth!.value as number)), horizon!, near);
			let colour: number[];
			if (y < line) {
				const t = y / Math.max(line, 1);
				colour =
					t < 0.55 ? mixed(top!, mid!, step(0, 0.55, t)) : mixed(mid!, low, step(0.55, 1, t));
			} else colour = mixed(low, sea!, step(0, scene * 0.9, y - line));
			const off = y - line;
			const glow =
				Math.exp(-((off / (scene * (off < 0 ? 0.3 : 0.4))) ** 2)) *
				step(0, 160, y) *
				(0.7 + 0.45 * near);
			const glowing = u.glowing!.value as number;
			colour = mixed(colour, mixed(low, [1, 1, 1], 0.4 * glowing ** 2), glow * 0.85 * glowing);
			// thinned out into the page's own colour across the foot
			return mixed(top!, colour, misted(foot - y - 0.3 * FOOT)).map((c) => c * 255);
		},

		/** The sky and the sea, once the sea's been worked out */
		draw() {
			renderer.clear();
			renderer.render(skyScene, flat);
			const layers = camera.layers.mask;
			camera.layers.set(SKY_LAYER);
			renderer.render(scene, camera);
			camera.layers.mask = layers;
			renderer.render(seaScene, flat);
		},

		dispose() {
			renderer.dispose();
		}
	};
}
