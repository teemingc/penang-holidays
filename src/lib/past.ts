let style: HTMLStyleElement | undefined;

/**
 * Styles the almanac in src/routes/+page.svelte for the day it is, `today`, as 2026-02-17: the
 * holidays gone by this year are struck through, and those of the months before this one hidden
 * until they're asked for. src/lib/boot.ts does it before the first paint, and the page again
 * once the day changes
 */
export function hidePast(today: string) {
	const [year, month, day] = today.split('-');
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
	// The page has its own copy of this module, so it finds the style by its id
	style ??= document.querySelector<HTMLStyleElement>('#past') ?? document.createElement('style');
	style.id = 'past';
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
