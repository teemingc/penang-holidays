import {
	MONTH,
	checkYear,
	iso,
	lines,
	month,
	span,
	yearOf,
	type Cell,
	type Span
} from './shared.ts';

// each reads what a school lists in its PDF for the year starting in `start`

const text = (pages: Cell[][]) => pages.flatMap((page) => lines(page)).join('\n');

/** A span whose last day can be in the year after its first: 19 Dec - 10 Jan */
function across(name: string, start: number, m1: string, d1: string, m2?: string, d2?: string) {
	const from = month(m1);
	const year = yearOf(start, from);
	if (!d2) return span(name, iso(year, from, d1));
	const to = m2 ? month(m2) : from;
	return span(name, iso(year, from, d1), iso(year + (to < from ? 1 : 0), to, d2));
}

/**
 * A list in the order of its dates, where an August after the new year is the last month of
 * the school's year, not its first
 */
function inOrder(entries: Span[], start: number): Span[] {
	const next = (date: string) => date.replace(/^\d+/, String(start + 1));
	let turned = false;
	return entries.map((entry) => {
		if (entry.date >= `${start + 1}-01`) turned = true;
		else if (turned && entry.date.startsWith(`${start}-08`)) {
			return span(entry.name, next(entry.date), entry.endDate && next(entry.endDate));
		}
		return entry;
	});
}

/**
 * Ideas: a grid of the year's days, headed "Term 1 (7th Sept - 4th Dec)" for each term. The
 * break after the last is on three lines in its last column, "22nd July till 6th September (End
 * of Academic Year Break)"
 */
export function ideas(pages: Cell[][], start: number): Span[] {
	const page = pages[0] ?? [];
	checkYear(text(pages), start);

	const day = `(\\d{1,2})(?:st|nd|rd|th) (${MONTH})`;
	const terms = [...text(pages).matchAll(new RegExp(`(Term \\d) \\(${day} - ${day}\\)`, 'gi'))];
	const entries = terms.map(([, name, d1, m1, d2, m2]) => across(name!, start, m1!, d1!, m2, d2));

	const till = page.find((cell) => / till /.test(cell.text));
	if (till) {
		const note = page
			.filter((c) => Math.abs(c.x - till.x) < 10 && c.y <= till.y && till.y - c.y < 20)
			.sort((a, b) => b.y - a.y)
			.map((c) => c.text)
			.join(' ');
		const [, d1, m1, d2, m2, name] =
			note.match(new RegExp(`${day} till ${day} \\((.+)\\)`, 'i')) ?? [];
		// both days are after the last term, in the year it ends
		if (name) {
			entries.push(span(name, iso(start + 1, month(m1!), d1!), iso(start + 1, month(m2!), d2!)));
		}
	}

	return entries;
}

/**
 * Pelita: two columns of months, September to February and March to August. Beside each
 * month's grid is its name, then what's on: "17 - 25 Mid-Term 1 Break"
 */
export function pelita(pages: Cell[][], start: number): Span[] {
	const page = pages[0] ?? [];
	checkYear(text(pages), start);

	const name = new RegExp(`^${MONTH}$`, 'i');
	// where the list of each column starts and where the grid after it does, by its week marks
	const lists = [...new Set(page.filter((c) => name.test(c.text)).map((c) => Math.round(c.x)))];
	const grids = page.filter((c) => /^(?:Su|W\d)$/.test(c.text)).map((c) => c.x);

	return lists
		.sort((a, b) => a - b)
		.flatMap((x) => {
			const entries: Span[] = [];
			let m = 0;
			for (const line of lines(page, x - 2, Math.min(...grids.filter((grid) => grid > x)))) {
				const [, d1, d2, title] = line.match(/^(\d{1,2})(?: ?- ?(\d{1,2}))? (.+)$/) ?? [];
				if (name.test(line)) m = month(line);
				// its year starts in september so its last month is the august after
				else if (m && title) {
					const year = m >= 9 ? start : start + 1;
					entries.push(span(title, iso(year, m, d1!), d2 && iso(year, m, d2)));
				}
			}
			return entries;
		});
}

/** Prince of Wales Island: a list beside the grids, "Oct 19-23 Half term break", or "Jan 24 - 28" */
export function powiis(pages: Cell[][], start: number): Span[] {
	checkYear(text(pages), start);
	const entry = new RegExp(`\\b(${MONTH}) (\\d{1,2})(?: ?- ?(\\d{1,2}))? ([A-Za-z].*)$`, 'i');

	const entries = text(pages)
		.split('\n')
		.flatMap((line) => {
			const [, m, d1, d2, name] = line.match(entry) ?? [];
			return name ? [across(name, start, m!, d1!, undefined, d2)] : [];
		});
	return inOrder(entries, start);
}

/**
 * Sri KDU: two columns of months, each with its remarks beside it, "12 Oct - 16 Oct - Term 1
 * half-term break". The second column runs on into the August after
 */
export function srikdu(pages: Cell[][], start: number): Span[] {
	const page = pages[0] ?? [];
	checkYear(text(pages), start);

	const remark = new RegExp(`^(\\d{1,2}) (${MONTH})(?: - (\\d{1,2}) (${MONTH}))? - (.+)$`, 'i');
	const mondays = page.filter((c) => c.text === 'Mon').map((c) => c.x);

	return page
		.filter((c) => c.text === 'Sun')
		.sort((a, b) => a.x - b.x)
		.flatMap((sunday, column) => {
			// remarks stop short of the next grid, the month named left of it and the colour key
			const next = Math.min(...mondays.filter((x) => x > sunday.x));
			const rows: string[] = [];
			for (const line of lines(page, sunday.x + 15, next - 40)) {
				// a long remark runs onto a line of its own
				if (remark.test(line) || rows.length === 0) rows.push(line);
				else rows[rows.length - 1] += ` ${line}`;
			}

			return rows.flatMap((row) => {
				const [, d1, m1, d2, m2, name] = row.match(remark) ?? [];
				if (!name) return [];
				const entry = across(name, start, m1!, d1!, m2, d2);
				// the second column is all in the year after, its august too
				if (column > 0 && entry.date.startsWith(`${start}-`)) {
					entry.date = entry.date.replace(/^\d+/, String(start + 1));
					if (entry.endDate) entry.endDate = entry.endDate.replace(/^\d+/, String(start + 1));
				}
				return [entry];
			});
		});
}

/** Straits: a list of holidays beside the grids, "10-18 Oct MidTerm Break" or "26-Aug Start of Term 1" */
export function straits(pages: Cell[][], start: number): Span[] {
	checkYear(text(pages), start);
	const entry = new RegExp(`(\\d{1,2})(?:-(\\d{1,2}))?[- ]+(${MONTH}) ([A-Za-z].*)$`, 'i');

	const entries = text(pages)
		.split('\n')
		.flatMap((line) => {
			const [, d1, d2, m, name] = line.match(entry) ?? [];
			return name ? [across(name, start, m!, d1!, undefined, d2)] : [];
		});
	return inOrder(entries, start);
}

/**
 * Wesley Methodist: a month to a block, headed "November 2026", with its events beside its
 * grid: "5-11 : Mid-semester break", or "19 Dec - 10 Jan : Semester Break"
 */
export function wesley(pages: Cell[][], start: number): Span[] {
	checkYear(text(pages), start);

	const heading = new RegExp(`^(${MONTH}) (\\d{4})\\b`, 'i');
	const event = new RegExp(
		`(?:(\\d{1,2}) (${MONTH}) - (\\d{1,2}) (${MONTH})|(\\d{1,2})(?: ?- ?(\\d{1,2}))?) : (.+)$`,
		'i'
	);

	const entries: Span[] = [];
	let m = '';
	// the heading of a block gives its year, as an august can be the next year
	let of = start;
	for (const line of text(pages).split('\n')) {
		const [, d1, m1, d2, m2, from, to, name] = line.match(event) ?? [];
		const [, named, year] = line.match(heading) ?? [];
		if (named && year) {
			m = named;
			of = month(m) >= 8 ? +year : +year - 1;
		} else if (name && m) entries.push(across(name, of, m1 ?? m, d1 ?? from!, m2, d2 ?? to));
	}
	return entries;
}
