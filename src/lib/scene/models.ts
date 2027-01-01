import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Shape } from './fleet.js';
import { seeded } from './layout.js';

type Point = [number, number];
type Point3 = [number, number, number];

/** One kind of vehicle to draw: close up, far off, and the texture they share */
export interface Model {
	near: THREE.BufferGeometry;
	far: THREE.BufferGeometry;
	skin: THREE.Texture;
}

// Textures are drawn here, in two layers: the colour of everything, and how much of it is paint,
// which takes the vehicle's own colour, from none, like glass and tyres, to all of it. The
// second goes into the texture's alpha
function drawing(size: number) {
	const layer = () => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = size;
		const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, size, size);
		return ctx;
	};
	const colour = layer();
	const paint = layer();
	return {
		/** Draws a shape in a colour; `painted`, a shade of the paint rather than its own colour */
		draw(
			fill: string | CanvasGradient,
			shape: (ctx: CanvasRenderingContext2D) => void,
			painted: number = 0
		) {
			colour.fillStyle = fill;
			const level = Math.round(painted * 255);
			paint.fillStyle = `rgb(${level} ${level} ${level})`;
			for (const ctx of [colour, paint]) {
				ctx.beginPath();
				shape(ctx);
				ctx.fill();
			}
		},
		gradient: (from: Point, to: Point, stops: [number, string][]) => {
			const g = colour.createLinearGradient(...from, ...to);
			for (const [at, tint] of stops) g.addColorStop(at, tint);
			return g;
		},
		/** As a texture, its top row first, so v runs down the drawing */
		texture() {
			const image = colour.getImageData(0, 0, size, size).data;
			const mask = paint.getImageData(0, 0, size, size).data;
			for (let i = 0; i < mask.length; i += 4) image[i + 3] = mask[i]!;
			const texture = new THREE.DataTexture(new Uint8Array(image.buffer), size, size);
			texture.colorSpace = THREE.SRGBColorSpace;
			texture.magFilter = THREE.LinearFilter;
			texture.minFilter = THREE.LinearMipmapLinearFilter;
			texture.generateMipmaps = true;
			texture.anisotropy = 4;
			texture.needsUpdate = true;
			return texture;
		}
	};
}
type Drawing = ReturnType<typeof drawing>;

/** The paint shows the vehicle's colour, and everything else on the texture its own */
export function skinned(material: THREE.MeshStandardMaterial) {
	const before = material.onBeforeCompile;
	material.onBeforeCompile = (shader, renderer) => {
		before.call(material, shader, renderer);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				'#include <map_fragment>',
				`vec4 skin = texture2D( map, vMapUv );
				vec3 coat = diffuse;
				#ifdef USE_COLOR
					coat *= vColor.rgb;
				#endif
				diffuseColor.rgb = skin.rgb * mix( vec3( 1.0 ), coat, skin.a );`
			)
			.replace('#include <color_fragment>', '');
	};
	return material;
}

const SIZE = 512;
const GAP = 4;
/** Wheels, and dabs of plain colour, in the corner of a vehicle's texture */
const WHEEL = { x: 436, size: 72 };

// Where each view of a vehicle is on its texture: its side, its front and back, and its top
function layout({ length, width, height }: Shape) {
	const scale = Math.min((SIZE - 8) / length, (SIZE - 24) / (2 * height + width), 210 / width);
	const ends = GAP * 2 + height * scale;
	const top = ends + GAP + Math.max(height * scale, 110);
	return {
		scale,
		side: (x: number, y: number): Point => [
			GAP + (x + length / 2) * scale,
			GAP + (height - y) * scale
		],
		front: (z: number, y: number): Point => [
			GAP + (z + width / 2) * scale,
			ends + (height - y) * scale
		],
		back: (z: number, y: number): Point => [
			GAP * 2 + (width * 1.5 + z) * scale,
			ends + (height - y) * scale
		],
		top: (x: number, z: number): Point => [
			GAP + (x + length / 2) * scale,
			Math.min(top, SIZE - GAP - width * scale) + (z + width / 2) * scale
		],
		wheel: (u: number, v: number): Point => [WHEEL.x + u * WHEEL.size, ends + v * WHEEL.size],
		paint: [WHEEL.x + 12, ends + WHEEL.size + 16] as Point,
		black: [WHEEL.x + 40, ends + WHEEL.size + 16] as Point
	};
}
type Layout = ReturnType<typeof layout>;

function uvs(geometry: THREE.BufferGeometry, at: (i: number) => Point, size = SIZE) {
	const uv = new Float32Array(geometry.attributes.position!.count * 2);
	for (let i = 0; i < uv.length / 2; i++) {
		const [x, y] = at(i);
		uv[i * 2] = x / size;
		uv[i * 2 + 1] = y / size;
	}
	return geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const plain = (geometry: THREE.BufferGeometry, at: Point, size = SIZE) => {
	const flat = geometry.index ? geometry.toNonIndexed() : geometry;
	return uvs(flat, () => at, size);
};

/** Each face takes the view of the vehicle it's turned towards */
function project(geometry: THREE.BufferGeometry, { side, front, back, top }: Layout) {
	const flat = geometry.index ? geometry.toNonIndexed() : geometry;
	const at = flat.attributes.position as THREE.BufferAttribute;
	const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
	const views: number[] = [];
	for (let i = 0; i < at.count; i += 3) {
		a.fromBufferAttribute(at, i);
		b.fromBufferAttribute(at, i + 1).sub(a);
		c.fromBufferAttribute(at, i + 2).sub(a);
		const n = b.cross(c).normalize();
		views.push(Math.abs(n.z) > 0.6 ? 0 : n.x > 0.35 ? 1 : n.x < -0.35 ? 2 : 3);
	}
	return uvs(flat, (i) => {
		const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
		const view = views[Math.floor(i / 3)]!;
		return view === 0 ? side(x, y) : view === 1 ? front(z, y) : view === 2 ? back(z, y) : top(x, z);
	});
}

/** A smooth skin over rings of points, one after another along x */
function loft(rings: Point3[][], closed: boolean) {
	const count = rings[0]!.length;
	const points = rings.flat(2);
	const index: number[] = [];
	for (let r = 0; r + 1 < rings.length; r++) {
		for (let i = 0; i < (closed ? count : count - 1); i++) {
			const a = r * count + i;
			const b = r * count + ((i + 1) % count);
			index.push(a, a + count, b, b, a + count, b + count);
		}
	}
	if (closed) {
		// The two ends, filled in from the middle
		for (const r of [0, rings.length - 1]) {
			const ring = rings[r]!;
			const middle = points.length / 3;
			points.push(ring[0]![0], (ring[0]![1] + ring[count / 2]![1]) / 2, 0);
			for (let i = 0; i < count; i++) {
				const [a, b] = [r * count + i, r * count + ((i + 1) % count)];
				if (r) index.push(b, a, middle);
				else index.push(a, b, middle);
			}
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	return geometry;
}

const mirrored = (half: Point3[], closed: boolean) => [
	...half,
	...half
		.slice(closed ? 1 : 0, -1)
		.reverse()
		.map(([x, y, z]): Point3 => [x, y, -z])
];

/** A body through cross-sections, each its place, half its width, its bottom and its top */
const body = (sections: [number, number, number, number][], round = 0.14) =>
	loft(
		sections.map(([x, w, lo, hi]) =>
			mirrored(
				[
					[x, lo, 0],
					[x, lo, w - 0.08],
					[x, Math.min(lo + 0.12, hi), w],
					[x, hi - round, w],
					[x, hi - round * 0.3, w - round * 0.3],
					[x, hi, w - round],
					[x, hi + 0.02, 0]
				],
				true
			)
		),
		true
	);

/** The windows and the roof, drawn in towards the top */
function greenhouse({ width, height, belt, glass: [back, rear, front, foot] }: Shape) {
	const base = belt - 0.04;
	const w = width / 2 - 0.03;
	const rings = (
		[
			[back, 0],
			[back + (rear - back) * 0.55, 0.62],
			[rear, 0.95],
			[(rear + front) / 2, 1],
			[front, 0.96],
			[front + (foot - front) * 0.5, 0.55],
			[foot, 0]
		] as Point[]
	).map(([x, rise]) => {
		const top = base + (height - base) * rise;
		const lean = 0.24 * rise;
		return mirrored(
			[
				[x, base, w],
				[x, base + (top - base) * 0.55, w - lean * 0.45],
				[x, top - 0.1 * rise, w - lean],
				[x, top - 0.02 * rise, w - lean - 0.12 * rise - 0.02],
				[x, top, 0]
			],
			false
		);
	});
	return loft(rings, false);
}

const block = ([x0, x1]: Point, [y0, y1]: Point, width: number) =>
	new THREE.BoxGeometry(x1 - x0, y1 - y0, width).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);

function wheel(
	radius: number,
	width: number,
	at: (u: number, v: number) => Point,
	size = SIZE,
	sides = 14
) {
	const disc = new THREE.CylinderGeometry(radius, radius, width, sides).rotateX(Math.PI / 2);
	const flat = disc.toNonIndexed();
	const p = flat.attributes.position as THREE.BufferAttribute;
	const n = flat.attributes.normal as THREE.BufferAttribute;
	return uvs(
		flat,
		(i) =>
			Math.abs(n.getZ(i)) > 0.9
				? at((p.getX(i) / radius + 1) / 2, (p.getY(i) / radius + 1) / 2)
				: at(0.5, 0.03),
		size
	);
}

function drawWheel(
	{ draw }: Drawing,
	[x, y]: Point,
	r: number,
	{ rim = '#b4b8bd', spokes = 5 } = {}
) {
	draw('#17181a', (c) => c.arc(x, y, r, 0, 7));
	draw(rim, (c) => c.arc(x, y, r * 0.68, 0, 7));
	for (let i = 0; i < spokes; i++) {
		const a = (i / spokes) * Math.PI * 2;
		draw('#2b2d30', (c) =>
			c.arc(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.15, 0, 7)
		);
	}
	draw('#6d7176', (c) => c.arc(x, y, r * 0.12, 0, 7));
}

const polygon = (points: Point[]) => (c: CanvasRenderingContext2D) => {
	points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
	c.closePath();
};

/** Everything on a vehicle that isn't its shape: windows, doors, lights, wheels, its plates */
function skin(shape: Shape, at: Layout) {
	const sheet = drawing(SIZE);
	const { draw, gradient } = sheet;
	const { length, width, height, belt, glass, axles, load, bus, bed } = shape;
	const [back, rear, front, foot] = glass;
	const { scale } = at;
	const half = length / 2;
	const w = width / 2;
	const nose = shape.bonnet ?? belt;
	const tail = shape.boot ?? belt;
	type View = (a: number, y: number) => Point;
	const rect = (view: View, [a, b]: Point, [lo, hi]: Point) =>
		polygon([view(a, lo), view(b, lo), view(b, hi), view(a, hi)]);
	const glassy = (view: View, lo: number, hi: number) =>
		gradient(view(0, hi), view(0, lo), [
			[0, '#0f151b'],
			[0.55, '#26323c'],
			[1, '#4b5b68']
		]);

	// The paint, darker towards the road
	for (const view of [at.side, at.front, at.back]) {
		const shade = gradient(view(0, height), view(0, 0.2), [
			[0, '#ffffff'],
			[0.55, '#f2f2f2'],
			[1, '#9c9c9c']
		]);
		const reach = view === at.side ? half : w;
		draw(shade, rect(view, [-reach, reach], [0, height]), 1);
	}

	// The sides
	const doors: number[] = [];
	if (bus) {
		draw(glassy(at.side, belt, 2.7), rect(at.side, [-half, half], [belt, 2.7]));
		for (let x = -half + 1.5; x < half - 1; x += 1.5)
			draw('#0a0c0e', rect(at.side, [x - 0.05, x + 0.05], [belt, 2.7]));
		draw('#c4c4c4', rect(at.side, [-half, half], [0.85, 1.05]), 1);
		doors.push(half - 0.5, half - 1.6, -0.6, -1.8);
	} else if (load) {
		const [from, to, top] = load;
		// Ribs down the side of what's carried
		for (let x = from; x < to; x += 0.3)
			draw('#cfcfcf', rect(at.side, [x, x + 0.13], [1.1, top]), 1);
		draw('#a8a8a8', rect(at.side, [from, to], [top - 0.1, top]), 1);
		draw('#8c8c8c', rect(at.side, [from, to], [1.1, 1.22]), 1);
		// The gap behind the cab, and the chassis
		draw('#1b1c1e', rect(at.side, [from, back], [0, 1.1]));
		const roof = Math.min(height, belt + 1.05);
		draw(
			glassy(at.side, belt, roof - 0.2),
			polygon([
				at.side(back + 0.75, belt),
				at.side(half - 0.12, belt),
				at.side(half - 0.3, roof - 0.25),
				at.side(back + 0.75, roof - 0.25)
			])
		);
		doors.push(back + 0.65, half - 0.15);
	} else {
		const top = height - 0.16;
		const sill = belt + 0.03;
		const rise = (top - sill) / (height - belt);
		const edge = (a: number, b: number) => a + (b - a) * rise;
		draw(
			glassy(at.side, sill, top),
			polygon([
				at.side(back + 0.28, sill),
				at.side(foot - 0.22, sill),
				at.side(edge(foot, front) - 0.1, top),
				at.side(edge(back, rear) + 0.12, top)
			])
		);
		// The pillars between the windows, and the doors below them
		const middle = (back + foot) / 2 + (bed ? 0 : 0.1);
		const pillars = length > 4.35 && !bed ? [middle, back + 0.95] : [middle, back + 0.55];
		for (const x of pillars) draw('#16191c', rect(at.side, [x - 0.04, x + 0.04], [sill, top]));
		doors.push(foot - 0.25, middle, Math.max(back + 0.5, axles[1]! + 0.3));
		for (const x of [foot - 1.1, middle - 0.9])
			draw('#6f6f6f', rect(at.side, [x, x + 0.18], [belt - 0.17, belt - 0.12]), 1);
	}
	for (const x of doors)
		draw('#7a7a7a', rect(at.side, [x - 0.012, x + 0.012], [0.35, load ? belt + 0.8 : belt]), 1);
	if (!load) draw('#232527', rect(at.side, [-half, half], [0, 0.3]));
	// Lights round the corners
	const lamp = load || bus ? 0.95 : nose - 0.24;
	const rearLamp = load || bus ? 0.9 : tail - 0.22;
	draw('#eef4f8', rect(at.side, [half - 0.38, half], [lamp, lamp + 0.15]));
	draw('#c4161c', rect(at.side, [-half, -half + 0.3], [rearLamp - 0.06, rearLamp + 0.16]));
	for (const x of axles) {
		const [cx, cy] = at.side(x, shape.wheel);
		const r = shape.wheel * scale;
		draw('#0b0c0d', (c) => c.arc(cx, cy, r * 1.16, 0, 7));
		drawWheel(sheet, [cx, cy], r);
	}

	// The front
	const roof = load ? Math.min(height, belt + 1.05) : height;
	const lean = load || bus ? 0.08 : 0.24;
	const pane = (view: View, lo: number, hi: number) =>
		draw(
			glassy(view, lo, hi),
			polygon([
				view(-w + 0.14, lo),
				view(w - 0.14, lo),
				view(w - lean - 0.1, hi),
				view(-w + lean + 0.1, hi)
			])
		);
	pane(at.front, belt + 0.02, roof - (bus ? 0.5 : 0.12));
	const grille = load || bus ? 0.65 : nose - 0.3;
	draw('#16181a', rect(at.front, [-w * 0.5, w * 0.5], [grille, grille + 0.17]));
	draw('#9a9ea3', rect(at.front, [-w * 0.5, w * 0.5], [grille + 0.08, grille + 0.1]));
	draw('#1d1f21', rect(at.front, [-w, w], [0, 0.42]));
	for (const z of [-1, 1]) {
		draw('#2a2d30', rect(at.front, [z * w, z * w * 0.55], [lamp - 0.03, lamp + 0.17]));
		draw('#f4f8fb', rect(at.front, [z * w * 0.95, z * w * 0.62], [lamp, lamp + 0.14]));
	}

	// The back
	if (load) {
		const top = load[2];
		draw('#8c8c8c', rect(at.back, [-0.03, 0.03], [1.1, top]), 1);
		for (const z of [-0.7, -0.3, 0.3, 0.7])
			draw('#85888c', rect(at.back, [z - 0.025, z + 0.025], [1.15, top - 0.05]));
		draw('#1b1c1e', rect(at.back, [-w, w], [0, 1.1]));
	} else {
		pane(at.back, belt + 0.06, bed ? height - 0.15 : roof - (bus ? 0.5 : 0.18));
		draw('#232527', rect(at.back, [-w, w], [0, 0.4]));
	}
	for (const z of [-1, 1]) {
		const lift = load ? 0.85 : rearLamp - 0.06;
		draw('#c4161c', rect(at.back, [z * w, z * w * 0.72], [lift, lift + 0.24]));
		draw('#e8902a', rect(at.back, [z * w, z * w * 0.72], [lift + 0.05, lift + 0.1]));
	}
	// Malaysian plates are white on black
	for (const [view, y] of [
		[at.front, 0.42],
		[at.back, load ? 0.6 : Math.max(0.45, tail - 0.4)]
	] as const) {
		draw('#0c0c0d', rect(view, [-0.28, 0.28], [y, y + 0.13]));
		for (let i = 0; i < 7; i++)
			draw('#eeeeee', rect(view, [-0.23 + i * 0.068, -0.19 + i * 0.068], [y + 0.03, y + 0.1]));
	}

	// The top: what slopes too little to be seen from in front
	if (!load && !bus) {
		draw('#1a232b', rect(at.top, [front + 0.08, foot - 0.02], [-w + 0.2, w - 0.2]));
		draw('#1a232b', rect(at.top, [back + 0.02, rear - 0.05], [-w + 0.2, w - 0.2]));
		for (const z of [-1, 1])
			draw('#b5b5b5', rect(at.top, [foot + 0.1, half - 0.25], [z * 0.5, z * 0.5 + 0.02]), 1);
		if (bed) {
			draw('#26282a', rect(at.top, [-half + 0.1, back - 0.06], [-w + 0.14, w - 0.14]));
			for (let z = -0.6; z <= 0.6; z += 0.15)
				draw('#3a3d40', rect(at.top, [-half + 0.1, back - 0.06], [z, z + 0.05]));
		}
	} else if (bus) {
		for (const x of [-3, 1.5]) draw('#b9bcbf', rect(at.top, [x - 0.8, x + 0.8], [-0.7, 0.7]));
	} else {
		for (let x = load![0]; x < load![1]; x += 0.6)
			draw('#d2d2d2', rect(at.top, [x, x + 0.25], [-w, w]), 1);
	}

	const [x0, y0] = at.wheel(0, 0);
	draw('#17181a', (c) => c.rect(x0, y0, WHEEL.size, WHEEL.size));
	drawWheel(
		sheet,
		at.wheel(0.5, 0.5),
		WHEEL.size / 2,
		load || bus ? { rim: '#d5d6d6', spokes: 8 } : {}
	);
	draw('#ffffff', (c) => c.rect(at.paint[0] - 10, at.paint[1] - 10, 20, 20), 1);
	draw('#0b0c0d', (c) => c.rect(at.black[0] - 10, at.black[1] - 10, 20, 20));
	return sheet.texture();
}

/** A car, a van, a lorry or a bus */
export function vehicleModel(shape: Shape): Model {
	const at = layout(shape);
	const { length, width, height, belt, glass, load, bus, axles } = shape;
	const [back, , , foot] = glass;
	const half = length / 2;
	const w = width / 2;
	const nose = shape.bonnet ?? belt;
	const tail = shape.boot ?? belt;
	const clear = 0.2;
	const near: THREE.BufferGeometry[] = [];
	const far: THREE.BufferGeometry[] = [];
	const loads: THREE.BufferGeometry[] = [];
	if (bus) {
		near.push(
			body(
				[
					[-half, w * 0.95, 0.4, height - 0.12],
					[-half + 0.15, w, 0.3, height],
					[half - 0.3, w, 0.3, height],
					[half, w * 0.93, 0.35, height - 0.2]
				],
				0.25
			)
		);
		far.push(block([-half, half], [0.1, height], width));
	} else if (load) {
		const [from, to, top] = load;
		const roof = Math.min(height, belt + 1.05);
		const cab = body(
			[
				[back, w * 0.96, 0.4, roof],
				[half - 0.5, w * 0.97, 0.35, roof],
				[half - 0.28, w * 0.97, 0.35, roof - 0.1],
				[half - 0.04, w * 0.96, 0.35, belt + 0.16],
				[half, w * 0.93, 0.42, belt]
			],
			0.12
		);
		const box = block([from, to], [1.1, top], width);
		const chassis = block([from + 0.1, back + 0.2], [0.55, 1.1], width * 0.45);
		near.push(cab, chassis);
		// Plain in front, where a car's windscreen would be
		loads.push(project(box, { ...at, front: () => at.paint }));
		far.push(block([back, half], [0.1, roof], width * 0.96), block([from, to], [0.1, top], width));
	} else {
		near.push(
			body([
				[-half, w * 0.84, 0.38, tail - 0.1],
				[-half + 0.1, w * 0.94, 0.26, tail - 0.02],
				[-half + 0.45, w * 0.99, clear, tail],
				[Math.max(back, -half + 0.6), w, clear, Math.max(tail, belt)],
				[foot, w, clear, Math.max(nose, belt) - 0.01],
				[foot + (half - foot) * 0.5, w * 0.98, clear, nose - 0.03],
				[half - 0.22, w * 0.93, 0.22, nose - 0.11],
				[half - 0.06, w * 0.86, 0.26, nose - 0.24],
				[half, w * 0.76, 0.34, nose - 0.34]
			]),
			greenhouse(shape)
		);
		const top = block([back, foot], [belt - 0.1, height], width - 0.1);
		const p = top.attributes.position as THREE.BufferAttribute;
		for (let i = 0; i < p.count; i++) {
			if (p.getY(i) < belt) continue;
			p.setX(i, p.getX(i) > 0 === foot > 0 && p.getX(i) > back + 0.1 ? glass[2] : glass[1]);
			p.setZ(i, p.getZ(i) * 0.78);
		}
		top.computeVertexNormals();
		far.push(block([-half, half], [0.1, Math.min(nose, tail)], width * 0.97), top);
	}

	const parts = [...near.map((part) => project(part, at)), ...loads];
	for (const x of axles) {
		for (const side of [-1, 1]) {
			const z = side * (w - (load || bus ? 0.16 : 0.09));
			parts.push(
				wheel(shape.wheel, load || bus ? 0.34 : 0.2, at.wheel).translate(x, shape.wheel, z)
			);
		}
	}
	for (const side of [-1, 1]) {
		const x = load || bus ? half - 0.1 : foot - 0.3;
		const y = load || bus ? belt + 0.35 : belt + 0.08;
		const tall = load || bus ? 0.5 : 0.13;
		parts.push(
			plain(
				new THREE.BoxGeometry(0.1, tall, 0.18).translate(x, y, side * (w + 0.06)),
				load || bus ? at.black : at.paint
			)
		);
	}
	// The dark under it
	const shadow = () =>
		plain(
			new THREE.PlaneGeometry(length * 0.97, width * 1.04)
				.rotateX(-Math.PI / 2)
				.translate(0, 0.02, 0),
			at.black
		);
	return {
		near: mergeGeometries([...parts, shadow()]),
		far: mergeGeometries([...far.map((part) => project(part, at)), shadow()]),
		skin: skin(shape, at)
	};
}

const DABS = {
	paint: ['#ffffff', 1],
	shade: ['#b8b8b8', 1],
	black: ['#141517', 0],
	seat: ['#26282b', 0],
	metal: ['#8b9096', 0],
	jeans: ['#2c3850', 0],
	shirt: ['#b9bcc0', 0.35],
	skin: ['#a8714d', 0],
	lamp: ['#f4f8fb', 0],
	tail: ['#c4161c', 0]
} as const;
type Dab = keyof typeof DABS;
const SMALL = 128;
const dab = (name: Dab): Point => {
	const i = Object.keys(DABS).indexOf(name);
	return [(i % 4) * 16 + 8, Math.floor(i / 4) * 16 + 8];
};

/** A small motorcycle, its rider on it, and the two apart, for when they've parted company */
export function motorcycleModel(): Model & {
	machine: THREE.BufferGeometry;
	person: THREE.BufferGeometry;
} {
	const sheet = drawing(SMALL);
	for (const [name, [tint, painted]] of Object.entries(DABS)) {
		const [x, y] = dab(name as Dab);
		sheet.draw(tint, (c) => c.rect(x - 8, y - 8, 16, 16), painted);
	}
	sheet.draw('#17181a', (c) => c.rect(64, 64, 64, 64));
	drawWheel(sheet, [96, 96], 32, { rim: '#9aa0a6', spokes: 6 });
	const tyre = (u: number, v: number): Point => [64 + u * 64, 64 + v * 64];

	const of = (name: Dab, geometry: THREE.BufferGeometry) => plain(geometry, dab(name), SMALL);
	/** A limb or a tube from one point to another */
	const limb = (name: Dab, from: Point3, to: Point3, [r0, r1]: Point, sides = 5) => {
		const a = new THREE.Vector3(...from);
		const along = new THREE.Vector3(...to).sub(a);
		// Its ends are out of sight inside what it joins
		const tube = new THREE.CylinderGeometry(r1, r0, along.length(), sides, 1, true);
		const turn = new THREE.Quaternion().setFromUnitVectors(
			new THREE.Vector3(0, 1, 0),
			along.clone().normalize()
		);
		return of(
			name,
			tube.applyQuaternion(turn).translate(...a.addScaledVector(along, 0.5).toArray())
		);
	};
	const ball = (name: Dab, [x, y, z]: Point3, r: number, [sx, sy, sz]: Point3 = [1, 1, 1]) =>
		of(name, new THREE.SphereGeometry(r, 7, 4).scale(sx, sy, sz).translate(x, y, z));
	const both = (part: (z: 1 | -1) => THREE.BufferGeometry) => [part(1), part(-1)];

	const machine = [
		...[0.62, -0.62].map((x) => wheel(0.3, 0.1, tyre, SMALL, 10).translate(x, 0.3, 0)),
		// The tail and the seat, the low step between, and the shield in front of the legs
		ball('paint', [-0.5, 0.66, 0], 0.2, [1.9, 0.75, 0.75]),
		ball('seat', [-0.35, 0.8, 0], 0.16, [2.4, 0.45, 0.85]),
		limb('paint', [-0.3, 0.55, 0], [0.3, 0.45, 0], [0.11, 0.1]),
		limb('paint', [0.28, 0.42, 0], [0.45, 0.95, 0], [0.16, 0.12], 8),
		ball('paint', [0.5, 0.95, 0], 0.14, [1, 1, 1.1]),
		ball('lamp', [0.6, 0.94, 0], 0.08),
		ball('tail', [-0.88, 0.7, 0], 0.06),
		limb('metal', [0.5, 0.95, 0], [0.63, 0.3, 0], [0.05, 0.06]),
		limb('black', [0.42, 1.05, -0.33], [0.42, 1.05, 0.33], [0.025, 0.025]),
		limb('metal', [-0.1, 0.3, 0.15], [-0.85, 0.42, 0.17], [0.04, 0.06]),
		of('black', block([-0.2, 0.2], [0.24, 0.5], 0.2)),
		of('shade', new THREE.BoxGeometry(0.34, 0.03, 0.12).translate(0.62, 0.62, 0))
	];
	const head = (x: number, y: number) => [
		ball('paint', [x, y, 0], 0.15),
		ball('black', [x + 0.05, y - 0.01, 0], 0.125, [1, 0.6, 1])
	];
	const rider = [
		limb('shirt', [-0.3, 0.85, 0], [-0.12, 1.38, 0], [0.16, 0.2], 8),
		...head(-0.05, 1.56),
		...both((z) => limb('jeans', [-0.28, 0.86, z * 0.1], [0.14, 0.78, z * 0.2], [0.1, 0.08])),
		...both((z) => limb('jeans', [0.14, 0.78, z * 0.2], [0.02, 0.34, z * 0.2], [0.08, 0.06])),
		...both((z) => limb('black', [-0.04, 0.32, z * 0.2], [0.18, 0.32, z * 0.2], [0.06, 0.05])),
		...both((z) => limb('shirt', [-0.12, 1.34, z * 0.2], [0.12, 1.1, z * 0.3], [0.07, 0.06])),
		...both((z) => limb('skin', [0.12, 1.1, z * 0.3], [0.42, 1.07, z * 0.28], [0.05, 0.04]))
	];
	const person = [
		limb('shirt', [0, 0.85, 0], [0, 1.4, 0], [0.16, 0.2], 8),
		...head(0, 1.58),
		...both((z) => limb('jeans', [0, 0.88, z * 0.09], [0, 0.08, z * 0.12], [0.1, 0.07])),
		...both((z) => limb('black', [-0.05, 0.05, z * 0.12], [0.16, 0.05, z * 0.12], [0.06, 0.05])),
		...both((z) => limb('shirt', [0, 1.35, z * 0.22], [0.02, 1.08, z * 0.29], [0.07, 0.06])),
		...both((z) => limb('skin', [0.02, 1.08, z * 0.29], [0.1, 0.82, z * 0.28], [0.05, 0.04]))
	];
	const far = [
		...[0.62, -0.62].map((x) => wheel(0.3, 0.1, tyre, SMALL, 6).translate(x, 0.3, 0)),
		of('paint', block([-0.85, 0.55], [0.4, 0.82], 0.28)),
		of('jeans', block([-0.3, 0.15], [0.6, 0.9], 0.5)),
		of('shirt', block([-0.35, 0], [0.9, 1.4], 0.45)),
		of('paint', block([-0.18, 0.08], [1.42, 1.7], 0.26))
	];
	return {
		near: mergeGeometries([...machine, ...rider]),
		far: mergeGeometries(far),
		machine: mergeGeometries(machine),
		person: mergeGeometries(person),
		skin: sheet.texture()
	};
}

/** Twenty metres of the road, all six lanes of it: worn asphalt, and the lines between lanes */
export function roadTexture(width: number, lines: { edges: number[]; lanes: number[] }) {
	const size = 1024;
	const canvas = document.createElement('canvas');
	canvas.width = size / 2;
	canvas.height = size;
	const ctx = canvas.getContext('2d')!;
	const random = seeded(5);
	ctx.fillStyle = '#3b3e45';
	ctx.fillRect(0, 0, size, size);
	for (let i = 0; i < 24000; i++) {
		ctx.fillStyle = random() < 0.5 ? 'rgb(0 0 0 / 0.16)' : 'rgb(255 255 255 / 0.07)';
		ctx.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random());
	}
	const at = (z: number) => (z / width + 0.5) * size;
	// Darker where the tyres run
	for (const z of lines.lanes.flatMap((l) => [l - 2.4, l - 1, l + 1, l + 2.4])) {
		ctx.fillStyle = 'rgb(0 0 0 / 0.1)';
		ctx.fillRect(0, at(z - 0.25), size, (0.5 / width) * size);
	}
	ctx.fillStyle = '#c9cac6';
	const thick = (0.16 / width) * size;
	for (const z of lines.edges) ctx.fillRect(0, at(z) - thick / 2, size, thick);
	// Two dashes to a length
	for (const z of lines.lanes) {
		for (const x of [0.1, 0.6]) {
			ctx.fillRect(x * canvas.width, at(z) - thick / 2, 0.2 * canvas.width, thick);
		}
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 8;
	return texture;
}
