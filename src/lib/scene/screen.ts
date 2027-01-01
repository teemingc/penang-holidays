// Where something projected by a camera, from -1 to 1 across and up, is on a screen of some size
// in pixels, from its top left. A number at a time, as the sea asks thousands of times a frame

export const acrossScreen = (x: number, width: number) => ((x + 1) / 2) * width;
export const downScreen = (y: number, height: number) => ((1 - y) / 2) * height;
