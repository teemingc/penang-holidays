// What has to be right from the first frame, before the page's own scripts have loaded, which
// can be a long while on a slow connection: the sky for the time of day in Penang, and the
// holidays gone by hidden. The page is prerendered, so only the browser knows what time it
// is. vite.config.ts bundles this into a script of its own, and src/hooks.server.ts puts it
// in the head of src/app.html, where it runs before anything is painted

import { paintSky, tint } from './backdrop.js';
import { until } from './languages.js';
import { hidePast } from './past.js';
import { now, penangDate, sunAt } from './sky.js';

const date = now();

hidePast(penangDate(date));

// How long till the one that leads, for the page's styles to show until its scripts say it
window.countDown = () => {
	const root = document.documentElement;
	for (const lead of document.querySelectorAll<HTMLElement>('.lead[data-date]')) {
		if (getComputedStyle(lead).display === 'none') continue;
		const text = until(lead.dataset.date!, penangDate(date), root.lang);
		root.style.setProperty('--until', JSON.stringify(text));
	}
};

const sun = sunAt(date);
const { top, palette } = tint(sun);

// The sky down the page is measured against the page, so it's painted once that's been parsed
// and laid out: the script at the end of src/app.html's body starts this watching, before
// the first frame, and it paints again whenever the page changes size, as its fonts arrive,
// until src/routes/+page.svelte takes over
window.skyWatch = new ResizeObserver(() => paintSky(top, palette, sun.elevation));
