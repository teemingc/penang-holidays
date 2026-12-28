import { parse } from 'node-html-parser';
import { MONTH, checkYear, iso, month, span, type Span } from './shared.ts';

// each reads what a school lists on its page for the year starting in `start`

/** Assumption lists every date of its year, each in a <time> */
export function assumption(html: string, start: number): Span[] {
	const entries = parse(html)
		.querySelectorAll('li')
		.flatMap((item) => {
			const [from, to] = item.querySelectorAll('time').map((t) => t.getAttribute('datetime'));
			const label = item.querySelectorAll('span').at(-1);
			// the li of a month holds those of its dates
			if (!from || !label || item.querySelector('li')) return [];
			// the label ends in a small tag that says what kind of day it is
			label.querySelector('small')?.remove();
			return [span(label.text, from, to)];
		});

	checkYear(`${entries[0]?.date.slice(0, 4)}/${entries.at(-1)?.date.slice(0, 4)}`, start);
	return entries;
}

/** Dalat: "Semester 1 Break - October 12-19, 2026", under "School Year 2026-2027" */
export function dalat(html: string, start: number): Span[] {
	const heading = parse(html)
		.querySelectorAll('h6')
		.find((h) => new RegExp(`School Year ${start}-${start + 1}`, 'i').test(h.text));
	if (!heading) throw new Error(`it has no School Year ${start}-${start + 1}`);

	const dates = new RegExp(
		`(Semester \\d \\w+) ?- ?(${MONTH}) (\\d{1,2})(?:-(\\d{1,2}))?, (\\d{4})`,
		'gi'
	);
	return [...(heading.parentNode?.text ?? '').matchAll(dates)].map(([, name, m, from, to, year]) =>
		span(name!, iso(+year!, month(m!), from!), to && iso(+year!, month(m!), to))
	);
}

/**
 * St. Christopher's: a heading, Term 1 or Half Term, then its dates in words, "Wednesday 26th
 * August 2026 to Friday 11th December 2026". A Pause is single days, "Friday 5th February 2027
 * and Friday 12th March 2027"
 */
export function scips(html: string, start: number): Span[] {
	const section = parse(html)
		.structuredText.split(/Academic Year Dates /)
		.find((text) => text.startsWith(`${start}-${start + 1}`));
	if (!section) throw new Error(`it has no Academic Year Dates ${start}-${start + 1}`);

	const day = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)? (${MONTH}) (\\d{4})`, 'gi');
	const entries: Span[] = [];
	let name = '';
	for (const line of section.split('\n')) {
		const days = [...line.matchAll(day)].map(([, d, m, y]) => iso(+y!, month(m!), d!));
		if (days.length === 0) name = line;
		else if (/ to /.test(line)) entries.push(span(name, days[0]!, days[1]));
		else entries.push(...days.map((date) => span(name, date)));
	}
	return entries;
}

/**
 * Stonyhurst: a table under "Academic Year 2026/2027", a row a term: its name, first day, last
 * day, and its holidays, "12 - 16 Oct 2026 (Half Term Break)" or "14 Dec - 1 Jan 2027 (Winter
 * Holiday)"
 */
export function stonyhurst(html: string, start: number): Span[] {
	// the table markup is askew and the parser loses the table around its rows
	const heading = html.search(new RegExp(`>\\s*Academic Year ${start}/${start + 1}\\s*</h2>`));
	const end = html.indexOf('</table>', heading);
	if (heading === -1 || end === -1)
		throw new Error(`it has no Academic Year ${start}/${start + 1}`);
	const table = parse(html.slice(heading, end));

	const day = (text: string) => {
		const [, d, m, y] = text.match(new RegExp(`(\\d{1,2}) (${MONTH}) (\\d{4})`, 'i')) ?? [];
		if (!y) throw new Error(`"${text}" isn't a date`);
		return iso(+y, month(m!), d!);
	};
	const holiday = new RegExp(
		`(\\d{1,2})(?: (${MONTH}))? ?- ?(\\d{1,2}) (${MONTH}) (\\d{4}) \\((.+?)\\)`,
		'gi'
	);

	return table.querySelectorAll('tr').flatMap((row) => {
		const cells = row.querySelectorAll('td').map((cell) => cell.text);
		if (cells.length < 4) return [];
		const [name, first, last, holidays] = cells as [string, string, string, string];
		return [
			span(name, day(first), day(last)),
			...[...holidays.matchAll(holiday)].map(([, d1, m1, d2, m2, year, title]) => {
				const [from, to] = [month(m1 ?? m2!), month(m2!)];
				// a holiday from december to january starts the year before
				return span(title!, iso(+year! - (from > to ? 1 : 0), from, d1!), iso(+year!, to, d2!));
			})
		];
	});
}

/**
 * Tenby: a table a term, headed "TERM 1" and "(26 August - 10 December 2026)", a row a date,
 * "5 - 9/10/2026", and what it is. The page gives the international school's calendar first,
 * then that of Sekolah Sri Tenby, the private school that shares its grounds
 */
export function tenby(html: string, start: number): Span[] {
	const from = html.indexOf('Tenby International School Penang Calendar');
	const to = html.indexOf('Sekolah Sri Tenby Penang Calendar', from);
	if (from === -1) throw new Error('it has no Tenby International School Penang Calendar');

	const header = new RegExp(`\\((\\d{1,2}) (${MONTH}) - (\\d{1,2}) (${MONTH}) (\\d{4})\\)`, 'i');
	const entries = new Map<string, Span>();
	const add = (entry: Span) => entries.set(`${entry.date} ${entry.name}`, entry);

	for (const table of parse(html.slice(from, to === -1 ? undefined : to)).querySelectorAll(
		'table'
	)) {
		const [term, dates] = table.querySelectorAll('th').map((cell) => cell.text.trim());
		const [, d1, m1, d2, m2, year] = dates?.match(header) ?? [];
		if (!term || !year) continue;
		const [first, last] = [month(m1!), month(m2!)];
		add(span(term, iso(+year - (first > last ? 1 : 0), first, d1!), iso(+year, last, d2!)));

		for (const row of table.querySelectorAll('tr')) {
			// the table sits inside another whose rows hold all of its cells
			const cells = row.querySelectorAll('td').map((cell) => cell.text.trim());
			if (cells.length !== 2) continue;
			const [date, name] = cells;
			// one day, a range of days, or a range across two months, and stars mark a note
			const [, d1, m1, d2, m2, y] =
				date?.match(/^\**(\d{1,2})(?:\/(\d{1,2}))?(?: - (\d{1,2})\/(\d{1,2}))?\/(\d{4})$/) ?? [];
			if (!name || !date) continue;
			if (!y || !(m1 ?? m2)) throw new Error(`"${date}" isn't a date`);
			const [from, to] = [+(m1 ?? m2)!, +(m2 ?? m1)!];
			add(span(name, iso(+y - (from > to ? 1 : 0), from, d1!), d2 && iso(+y, to, d2)));
		}
	}

	checkYear([...entries.values()].map((e) => e.date.slice(0, 4)).join('/'), start);
	return [...entries.values()];
}

/**
 * Phor Tay: the words of each page of its planner, a month a page, headed "2026年 [1月]", a row a
 * day: the day of the week, the date, and what's on, "四 1 公共假期：元旦". A day off is a school
 * holiday (学校假期), a public holiday (公共假期), one the ministry adds (教育部特批假期) or one in lieu (补假)
 */
export function phortay(text: string, start: number): Span[] {
	const entries: Span[] = [];

	for (const [, page] of text.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
		const [, year, month] = page!.match(/(\d{4})年 \[(\d{1,2})月\]/) ?? [];
		if (Number(year) !== start) continue;

		// a number in the text is a row only when it is that day of the week
		const rows = [...page!.matchAll(/([日一二三四五六])\s+(\d{1,2})(?=\s|$)/g)].filter(
			([, weekday, day]) =>
				'日一二三四五六'.indexOf(weekday!) === new Date(iso(start, +month!, day!)).getUTCDay()
		);
		for (const [i, row] of rows.entries()) {
			// the next column says who sees to it
			const event = page!.slice(row.index + row[0].length, rows[i + 1]?.index).trim();
			const [name = ''] = event.split(/\s{3,}/);
			if (name.includes('学校假期')) entries.push(span('学校假期', iso(start, +month!, row[2]!)));
			else if (/^(?:公共假期|教育部特批假期)|补假/.test(name)) {
				entries.push(span(name, iso(start, +month!, row[2]!)));
			}
		}
	}

	if (entries.length === 0) throw new Error(`it isn't the ${start} planner`);
	return entries;
}
