import * as THREE from 'three';
import { shade, type Palette, type Sun } from '../sky.js';

const color = (rgb: number[]) =>
	new THREE.Color().setRGB(rgb[0]! / 255, rgb[1]! / 255, rgb[2]! / 255, THREE.SRGBColorSpace);

/** The light on the scene, from the sun, or by night from the moon, and the haze it fades into */
export function createLights(scene: THREE.Scene) {
	const fog = new THREE.Fog(0x000000, 900, 7000);
	scene.fog = fog;
	// It falls on the sky's things as well as the bridge
	const sunLight = new THREE.DirectionalLight(0xffffff, 1);
	sunLight.layers.enableAll();
	scene.add(sunLight, sunLight.target);
	const skyLight = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
	skyLight.layers.enableAll();
	scene.add(skyLight);

	return {
		/**
		 * Lit for where the sun is. Returns the way to what's shining, whether that's the moon, how
		 * far into twilight it is, from 0 to 1, and the colour of the sky overhead
		 */
		light(sun: Sun, palette: Palette) {
			const night = sun.elevation < 0;
			const elevation = Math.max(0.12, Math.abs(sun.elevation));
			const azimuth = night ? sun.azimuth + Math.PI : sun.azimuth;
			const direction = new THREE.Vector3(
				Math.sin(azimuth) * Math.cos(elevation),
				Math.sin(elevation),
				-Math.cos(azimuth) * Math.cos(elevation)
			);
			// Through twilight, with the sun low and the horizon glowing behind it, the bridge is a
			// silhouette against the sky: less lit by the sun, in the cool light of the sky overhead
			// rather than the warm light of the horizon, the nearer the sun is to it
			const twilight = Math.max(0, 1 - Math.abs(sun.elevation) / ((12 * Math.PI) / 180));
			const overhead = shade(palette.top, sun);
			sunLight.position.copy(direction).multiplyScalar(2000);
			sunLight.color = color(palette.light);
			sunLight.intensity = palette.strength * (1 - 0.6 * twilight);
			skyLight.color = color(
				palette.ambient.map((c, i) => c + (overhead[i]! - c) * 0.7 * twilight)
			);
			skyLight.groundColor = color(palette.sea);
			skyLight.intensity = 0.4 + palette.strength * 0.25;
			fog.color = color(palette.horizon);
			return { direction, night, twilight, overhead };
		}
	};
}
