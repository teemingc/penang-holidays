// What has to be right from the first frame, before the page's own scripts have loaded, which
// can be a long while on a slow connection: the sky for the time of day in Penang, and the
// holidays gone by hidden. The page is prerendered, so only the browser knows what time it
// is. vite.config.ts bundles this into a script of its own, and src/hooks.server.ts puts it
// in the head of src/app.html, where it runs before anything is painted

import { paintSky, tint } from './backdrop.js';
import { until } from './languages.js';
import { now, penangDate, sunAt } from './sky.js';

const date = now();

// The holidays gone by this year are struck through from the first paint, and those of the
// months before this one hidden until they're asked for: every day before today, as whole
// months and then days of this one. See the almanac in src/routes/+page.svelte
{
	const [year, month, day] = penangDate(date).split('-');
	// and last year, for a page built in it
	const before = [`[data-date^="${Number(year) - 1}-"]`];
	const two = (n: number) => String(n).padStart(2, '0');
	for (let m = 1; m < Number(month); m++) before.push(`[data-date^="${year}-${two(m)}"]`);
	const gone = [...before];
	for (let d = 1; d < Number(day); d++) gone.push(`[data-date="${year}-${month}-${two(d)}"]`);
	const past = `:is(${gone.join()})`;
	const earlier = `.month:is(${before.join()})`;
	// The next one leads: still to come, when the one before it, if there is one, is gone
	const afterPast = past.replaceAll('data-date', 'data-after');
	const style = document.createElement('style');
	style.textContent = `
		.months:not(.all) ${earlier} li${past},
		.months:not(.all) ${earlier}:not(:has(li:not(${past}))) { display: none }
		.almanac .months li${past}, .almanac li${past} .when { color: var(--ink-faint) }
		.almanac li${past} :is(.name, .name a) { text-decoration: line-through 1px }
		.leads:not(:has([data-date]:not(${past}))) .over { display: block }
		.almanac:has(${earlier} li${past}) .earlier { display: block }
		.lead[data-date]:not(${past}):is(:not([data-after]), ${afterPast}) { display: block }
	`;
	document.head.append(style);
}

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
