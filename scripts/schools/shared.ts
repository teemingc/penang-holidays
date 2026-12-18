import { getDocumentProxy } from 'unpdf';
import type { SchoolYear, Span } from '../../src/lib/private-schools.ts';

export type { SchoolYear, Span };

/**
 * A year as it's read: its terms too, which say where the year starts and where its breaks
 * are, but aren't kept
 */
export type Read = SchoolYear & { terms: Span[] };

const DAY = 24 * 60 * 60 * 1000;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Any month's name, or the start of it: Sept, AUGUST */
export const MONTH = `(?:${MONTHS.join('|')})[a-z]*`;

/** The number of a month, 1 to 12, from its name or the start of it */
export function month(name: string): number {
	const index = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
	if (index === -1) throw new Error(`"${name}" isn't a month`);
	return index + 1;
}

export const iso = (year: number, month: number, day: number | string) =>
	`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/**
 * The year a month falls in, when the calendar leaves it out: August to December are in the
 * year the academic year starts, the rest in the next
 */
export const yearOf = (start: number, month: number) => (month >= 8 ? start : start + 1);

export function span(name: string, date: string, endDate?: string): Span {
	name = name.replace(/\s+/g, ' ').trim();
	return endDate && endDate !== date ? { name, date, endDate } : { name, date };
}

/** Throws unless the calendar says it's for the academic year that starts in `start` */
export function checkYear(text: string, start: number) {
	const years = new RegExp(`${start}\\s?[-/–]\\s?(?:20)?${(start + 1) % 100}\\b`);
	if (!years.test(text)) throw new Error(`it isn't the ${start}/${start + 1} calendar`);
}

const last = (s: Span) => s.endDate ?? s.date;
const shift = (date: string, days: number) =>
	new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
/** How many days there are from one to another, both counted, or less than one if they're out of order */
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY + 1;
const weekend = (date: string) => [0, 6].includes(new Date(date).getUTCDay());

const TERM = /\b(term|semester|quarter)\s*(\d+(?:\.\d+)?)|\bQ(\d)\b/i;
const OF_A_TERM = /\b(?:term|semester|academic|AY|Q\d)\b/i;
const STARTS = /\b(?:begins|starts?|first day|1st day)\b/i;
const ENDS = /\b(?:ends?|last day)\b/i;
// club starts, breaks and fee dates mention a term without being its first or last day
const NOT_A_TERM_DAY = /break|exam|test|CCA|week|lesson|due/i;
// staff return days before the term starts for pupils
const NOT_FOR_ALL = /\b(?:staff|teachers?|new (?:students|pupils))\b/i;

// named as time off school whatever its length
const BREAK = /break|pause|half[- ]?term|school holidays?|school closed|no school/i;
// public holidays by the names calendars give them, christmas but not a christmas fair
const FESTIVE =
	/\b(?:holiday|closed|PH\b|lieu|replacement|new year|CNY\b|raya|aidilfitri|haji|deepavali|christmas(?: day|(?! \w))|boxing day|good friday|merdeka|national day|malaysia day|thaipusam|nuzul|wesak|muharram|birthday|labour day|heritage)/i;
const NOT_CLOSED =
	/\b(?:exam(?:ination)?|test|training|fee|withdrawal|induction|CCA|camp|party|parties|programme|concert|celebration|report|meeting|service)s?\b|remains open|for (?:primary|secondary)/i;

function termName(name: string): string | undefined {
	const [, kind, number, quarter] = name.match(TERM) ?? [];
	if (quarter) return `Quarter ${quarter}`;
	return kind && `${kind[0]!.toUpperCase()}${kind.slice(1).toLowerCase()} ${number}`;
}

/**
 * A school's year from what its calendar lists, in any order: terms given whole ("Term 1", with
 * both days), or as the days they start and end ("Term 1 Begins", "End of Term 1"), and the
 * holidays among everything else it lists.
 */
export function arrange(start: number, entries: Span[]): Read {
	const sorted = entries
		.filter((e) => e.date <= `${start + 1}-08-31`)
		.toSorted((a, b) => a.date.localeCompare(b.date) || last(b).localeCompare(last(a)));

	const terms: Span[] = [];
	const rest: Span[] = [];
	for (const entry of sorted) {
		const { name, date } = entry;
		const marks = OF_A_TERM.test(name) && !NOT_A_TERM_DAY.test(name);
		if (/^(?:term|semester|quarter) [\d.]+$/i.test(name) && entry.endDate) {
			terms.push({ ...entry, name: termName(name)! });
		} else if (marks && STARTS.test(name)) {
			// not the first day of the year after, nor one a whole term already gives
			const of = termName(name) ?? '';
			const listed = terms.some((term) => term.date === date || (of && term.name === of));
			if (date <= `${start + 1}-07-31` && !listed && !NOT_FOR_ALL.test(name)) {
				terms.push({ name: of, date });
			}
		} else if (marks && ENDS.test(name)) {
			const open = terms.at(-1);
			// an end marker for another term must not close this one
			const of = termName(name);
			const same = !of || !open?.name || of === open.name;
			if (open && !open.endDate && date > open.date && same) open.endDate = date;
		} else rest.push(entry);
	}

	// an unnamed first day takes the number before that of the next term
	for (const [i, term] of terms.entries()) {
		if (term.name) continue;
		const [kind, number] = terms[i + 1]?.name.split(' ') ?? [];
		term.name = `${kind ?? 'Term'} ${Number(number) > 1 ? Number(number) - 1 : i + 1}`;
	}

	const first = terms[0]?.date;
	if (!first) throw new Error('found no term dates in it');
	if (first < `${start}-07-15` || first > `${start}-10-31`) {
		throw new Error(`its first term starts on ${first}, so it isn't the ${start} calendar`);
	}

	// not what ends before the first term, a weekend festival, or the august of next year
	const closed = rest.filter(
		(e) =>
			!NOT_CLOSED.test(e.name) &&
			last(e) >= first &&
			(BREAK.test(e.name) ||
				(FESTIVE.test(e.name) &&
					e.date <= `${start + 1}-07-31` &&
					!(weekend(e.date) && weekend(last(e)) && last(e) <= shift(e.date, 1))))
	);

	// terms without a named break between them leave the days between as the break
	for (const [i, term] of terms.entries()) {
		const next = terms[i + 1];
		if (!term.endDate || !next) continue;
		const [from, to] = [shift(term.endDate, 1), shift(next.date, -1)];
		const length = days(from, to);
		const listed = closed.some(
			(h) => days(h.date > from ? h.date : from, last(h) < to ? last(h) : to) * 2 >= length
		);
		// shorter is a weekend or one with a holiday beside it
		if (length >= 5 && !listed) closed.push(span(`End of ${term.name} Break`, from, to));
	}

	return { year: `${start}/${start + 1}`, terms, holidays: join(closed) };
}

/**
 * The year of a school whose year is the calendar's, from the holidays its calendar marks as
 * such: there's nothing to tell apart, only days listed one by one, or twice, to make one of
 */
export function yearly(year: number, entries: Span[]): Read {
	const holidays = join(
		entries
			.filter((e) => e.date.startsWith(`${year}-`))
			// some names end with their dates again
			.map((e) => ({ ...e, name: e.name.replace(/\s*[(（][\d/\-–]+[)）]$/, '').trim() }))
		// not a day or two that are a weekend
	).filter((h) => !(weekend(h.date) && weekend(last(h)) && last(h) <= shift(h.date, 1)));
	if (holidays.length === 0) throw new Error(`it has no holidays in ${year}`);

	return { year: String(year), terms: [], holidays };
}

/**
 * Holidays by date, without those that fall inside a longer one, and with those of one name
 * made one when they run on from each other or have only a weekend between them
 */
function join(holidays: Span[]): Span[] {
	const joined: Span[] = [];
	const count = (name: string) => holidays.filter((h) => h.name === name).length;
	const sorted = holidays.toSorted(
		(a, b) =>
			a.date.localeCompare(b.date) ||
			last(b).localeCompare(last(a)) ||
			// a feed lists a day's events in any order, so the name it keeps is the commoner one
			count(b.name) - count(a.name) ||
			(a.name < b.name ? -1 : 1)
	);

	for (const holiday of sorted) {
		if (joined.some((h) => h.date <= holiday.date && last(h) >= last(holiday))) continue;

		const before = joined.findLast((h) => h.name === holiday.name);
		let next = before && shift(last(before), 1);
		while (next && next < holiday.date && weekend(next)) next = shift(next, 1);

		if (before && next && holiday.date <= next) before.endDate = last(holiday);
		else joined.push(holiday);
	}

	return joined;
}

/** A piece of text on a page of a PDF, and where it is: x from the left, y from the bottom */
export interface Cell {
	x: number;
	y: number;
	text: string;
}

/** The text on each page of a PDF, with where each piece is, to tell a calendar's columns apart */
export async function readCells(pdf: Uint8Array): Promise<Cell[][]> {
	// a copy, as reading the PDF hands its buffer over
	const document = await getDocumentProxy(pdf.slice());
	const pages: Cell[][] = [];

	for (let number = 1; number <= document.numPages; number++) {
		const { items } = await (await document.getPage(number)).getTextContent();
		pages.push(
			items.flatMap((item) =>
				'str' in item && item.str.trim()
					? [{ x: item.transform[4], y: item.transform[5], text: item.str.trim() }]
					: []
			)
		);
	}

	return pages;
}

/** A page's lines of text from the top, of the pieces between two x positions */
export function lines(page: Cell[], from = 0, to = Infinity): string[] {
	const rows: Cell[][] = [];
	for (const cell of page.toSorted((a, b) => b.y - a.y)) {
		if (cell.x < from || cell.x >= to) continue;
		const row = rows.at(-1);
		// pieces of one line can sit a little above or below each other
		if (row && row[0]!.y - cell.y <= 4) row.push(cell);
		else rows.push([cell]);
	}
	return rows.map((row) =>
		row
			.sort((a, b) => a.x - b.x)
			.map((cell) => cell.text)
			.join(' ')
	);
}

/** The day in Malaysia an event of a feed starts or ends, and whether it's given as whole days */
function day(event: string, key: 'DTSTART' | 'DTEND') {
	const [, y, m, d, hour, minute, utc] =
		event.match(
			new RegExp(`^${key}[^:\\n]*:(\\d{4})(\\d{2})(\\d{2})(?:T(\\d{2})(\\d{2})\\d{2}(Z)?)?`, 'm')
		) ?? [];
	if (!y) return undefined;
	// times are in UTC, which is the day before until 8am in Malaysia
	const date = utc
		? new Date(Date.UTC(+y, +m! - 1, +d!, +hour! + 8, +minute!)).toISOString().slice(0, 10)
		: `${y}-${m}-${d}`;
	return { date, whole: !hour };
}

/**
 * The events of a calendar feed (iCalendar) that start in an academic year, August to July, or
 * in a calendar year
 */
export function events(feed: string, start: number, calendar = false): Span[] {
	const [first, final] = calendar
		? [`${start}-01-01`, `${start}-12-31`]
		: [`${start}-08-01`, `${start + 1}-07-31`];
	// a long line is folded onto the next, which then starts with a space
	const unfolded = feed.replace(/\r?\n[ \t]/g, '');

	return [...unfolded.matchAll(/BEGIN:VEVENT[^]*?END:VEVENT/g)].flatMap(([event]) => {
		const from = day(event, 'DTSTART');
		const to = day(event, 'DTEND');
		const name = event.match(/^SUMMARY[^:\n]*:(.*)$/m)?.[1]?.replace(/\\(.)/g, '$1');
		if (!from || !name) return [];

		const { date } = from;
		if (date < first || date > final) return [];
		// the end of a whole day event is the day after its last
		const end = to && shift(to.date, to.whole ? -1 : 0);
		return [span(name, date, end && end > date ? end : undefined)];
	});
}
