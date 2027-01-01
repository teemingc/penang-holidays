// The lists of holidays in src/routes/+page.svelte: the next one, which leads, and a year's by
// month

import type { Holiday } from './holidays.js';
import { TAGS, until, type Language } from './languages.js';

/** A holiday as the page has it, with the article that explains it */
type Listed = Holiday & { origin?: string };

const after = (date: string) => new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10);

/**
 * The days off school either side of a holiday are published apart, as 27 and 29 October are
 * around Deepavali: with only days off between them, they're one stretch, and listed as one
 */
function joinSchool<T extends Listed>(holidays: T[]): T[] {
	const off = new Set(holidays.filter((h) => h.type !== 'school').map((h) => h.date));
	const list: T[] = [];
	for (const h of holidays) {
		const i = list.findLastIndex((o) => o.type === 'school' && o.name === h.name);
		const before = list[i];
		if (h.type === 'school' && before) {
			let day = after(before.endDate ?? before.date);
			while (off.has(day)) day = after(day);
			if (day === h.date) {
				list[i] = { ...before, endDate: h.endDate ?? h.date };
				continue;
			}
		}
		list.push(h);
	}
	return list;
}

/**
 * The year's holidays by month, the next one from `today` marked. The school holidays are shown
 * with them but set apart, and never the next: they aren't days off work
 */
export function monthsOf(holidays: Listed[], year: number, language: Language, today?: string) {
	const tag = TAGS[language];
	const next = today && holidays.find((h) => h.type !== 'school' && h.date >= today)?.date;
	const monthName = new Intl.DateTimeFormat(tag, { month: 'long', timeZone: 'UTC' });
	const weekday = new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: 'UTC' });
	// A school holiday's days: Monday, 16 Feb for one, and 21 – 29 Mar for a run of them
	const one = new Intl.DateTimeFormat(tag, {
		weekday: 'long',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	});
	const run = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' });

	// A holiday has no id of its own and two can fall on one date, so each is known by its date
	// and which of that date's it is: the same in every language, so a switch changes its words
	// in place
	const known = holidays.map((h, i) => ({
		...h,
		id: `${h.date}.${holidays.slice(0, i).filter((o) => o.date === h.date).length}`
	}));
	const rows = joinSchool(known).map((h) => {
		const date = new Date(`${h.date}T00:00:00Z`);
		const school = h.type === 'school';
		// A school holiday is gone once its last day is
		const last = h.endDate ?? h.date;
		return {
			...h,
			school,
			last,
			day: date.getUTCDate(),
			weekday: weekday.format(date),
			days: h.endDate ? run.formatRange(date, new Date(`${last}T00:00:00Z`)) : one.format(date),
			next: !school && h.date === next
		};
	});

	// Each is under its month, and one that runs into other months is under those too, at
	// their head: the months of this year it has days in, so one that began the year before,
	// as the school holiday over the new year does, starts under January
	const within = (month: string) => (month < `${year}-01` ? `${year}-01` : month.slice(0, 7));
	const placed = rows.flatMap((row) => {
		const first = within(row.date);
		const final = row.last > `${year}-12-31` ? `${year}-12` : row.last.slice(0, 7);
		const count = Number(final.slice(5)) - Number(first.slice(5)) + 1;
		return Array.from({ length: count }, (_, i) => ({
			key: `${year}-${String(Number(first.slice(5)) + i).padStart(2, '0')}`,
			// the ones running on from an earlier month come before the month's own
			order: i === 0 && first === row.date.slice(0, 7) ? row.date : '',
			row
		}));
	});
	placed.sort((a, b) => a.key.localeCompare(b.key) || a.order.localeCompare(b.order));

	return [...Map.groupBy(placed, ({ key }) => key)].map(([key, here]) => {
		const rows = here.map(({ row }) => row);
		// The days off work that fall in a school holiday are listed within it
		const around = (row: (typeof rows)[number]) =>
			row.school
				? undefined
				: rows.find((o) => o.school && o.date <= row.date && row.date <= o.last);
		return {
			key,
			name: monthName.format(new Date(`${key}-01T00:00:00Z`)),
			holidays: rows
				.filter((row) => !around(row))
				.map((row) => ({
					...row,
					within: rows.filter((o) => around(o) === row),
					// whether it runs on from the month before, and into the next
					from: row.date.slice(0, 7) < key,
					into: row.last.slice(0, 7) > key
				}))
		};
	});
}

/**
 * The next holiday leads the almanac. Only the browser knows which that is, so each of
 * `holidays` is here, with the one before it, for src/lib/boot.ts to show one
 */
export function leadsOf(holidays: Listed[], language: Language, today?: string) {
	const tag = TAGS[language];
	const when = new Intl.DateTimeFormat(tag, {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
	const ahead = holidays.filter((h) => h.type !== 'school');
	return ahead.map((h, i) => ({
		name: h.name,
		date: h.date,
		tentative: h.tentative,
		after: ahead[i - 1]?.date,
		when: when.format(new Date(h.date)),
		until: today && until(h.date, today, tag)
	}));
}
