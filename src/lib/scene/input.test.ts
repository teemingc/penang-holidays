import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createInput } from './input.ts';
import { BIKES, CARS } from './layout.ts';
import type { Traffic } from './traffic.ts';
import type { Loose, Vehicles } from './vehicles.ts';

test('holds one vehicle at a time, for the pointer that picked it up', () => {
	const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
	camera.position.set(0, 1, 100);
	camera.updateMatrixWorld();

	// Two vehicles in view, either side of the middle, and the rest behind the camera
	const spots = new Float32Array((CARS + BIKES) * 3).fill(500);
	spots.set([-10, 0, 0, 10, 0, 0]);
	const taken = new Set<number>();
	const lifted: number[] = [];
	const released: number[] = [];
	const vehicles = {
		lift(id: number) {
			taken.add(id);
			lifted.push(id);
			return { id, mesh: new THREE.Group(), velocity: new THREE.Vector3() } as unknown as Loose;
		},
		release: (vehicle: Loose & { id?: number }) => released.push(vehicle.id!),
		waft() {}
	} as unknown as Vehicles;
	const host = {
		style: {},
		addEventListener() {},
		setPointerCapture() {},
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 })
	} as unknown as HTMLElement;
	const input = createInput(host, camera, { spots, taken } as unknown as Traffic, vehicles);

	const at = (pointerId: number, x: number) => {
		const clientX = 200 + (x / (100 * Math.tan(Math.PI / 12))) * 200;
		const event = { pointerId, clientX, clientY: 200, pointerType: 'touch', button: 0 };
		return { ...event, preventDefault() {} } as unknown as PointerEvent;
	};

	input.down(at(1, -10));
	input.down(at(2, 10));
	input.up(at(2, 10));
	expect([lifted, released]).toEqual([[0], []]);
	input.up(at(1, -10));
	expect(released).toEqual([0]);

	// Once it's let go, another pointer can pick one up
	input.down(at(2, 10));
	input.up(at(2, 10));
	expect([lifted, released]).toEqual([
		[0, 1],
		[0, 1]
	]);
});
