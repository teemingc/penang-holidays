import * as THREE from 'three';
import { EYE, LOOK, fovAt, horizonAt } from './lens.js';

/** The camera on the bridge, and the wider views of the same scene its canvases are drawn in */
export function createViews() {
	const camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
	camera.position.set(...EYE);
	camera.lookAt(...LOOK);
	// The bridge's canvas reaches up behind the header, so a car flung high can fly across the
	// window and through the words. It's drawn through a second camera that sees the same view as
	// the first, extended upwards; everything else works in the first camera's view
	const tall = new THREE.PerspectiveCamera();
	// The sky's canvas, and the sea drawn into it, reach further still, out to the sides of
	// the window, so their mist can thin out right at the edges of the screen, past the
	// page's margins
	const wide = new THREE.PerspectiveCamera();
	const broad = new THREE.PerspectiveCamera();

	// The scene, how far it is from the window's left and its canvas's top, the window's width
	// and the height of the sky's canvas, in CSS pixels
	let size = { w: 1, h: 1, left: 0, above: 0, across: 1 };
	let deep = 1;

	return {
		camera,
		tall,
		wide,
		broad,

		/**
		 * For a scene `w` by `h`, `left` from the edge of a window `across` wide, with `above` of
		 * the bridge's canvas over it. Returns how far down the horizon is
		 */
		resize(next: typeof size) {
			size = next;
			const { w, h, left, above, across } = size;
			camera.aspect = w / h;
			camera.fov = fovAt(w / h);
			camera.updateProjectionMatrix();
			// Never rendered itself, so its place in the world is kept up to date here
			camera.updateMatrixWorld();
			tall.copy(camera);
			tall.setViewOffset(w, h, 0, -above, w, h + above);
			broad.copy(camera);
			broad.setViewOffset(w, h, -left, 0, across, h);
			return horizonAt(w / h) * h;
		},

		/** Once the sky's canvas is known to be `height` high */
		deepen(height: number) {
			deep = height;
			const { w, h, left, above, across } = size;
			wide.copy(camera);
			wide.setViewOffset(w, h, -left, -above, across, deep);
		},

		/** How far across the window something `x` across the scene is, from 0 to 1 */
		share: (x: number) => (x + size.left) / size.across,

		/** The way from the camera to what's seen at (x, y) on the scene */
		towards({ x, y }: { x: number; y: number }) {
			return new THREE.Vector3(
				((x + size.left) / size.across) * 2 - 1,
				1 - ((y + size.above) / deep) * 2,
				0.5
			)
				.unproject(wide)
				.sub(wide.position)
				.normalize();
		}
	};
}
