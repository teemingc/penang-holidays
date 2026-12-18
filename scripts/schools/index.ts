import { assumption, dalat, phortay, scips, stonyhurst, tenby } from './pages.ts';
import type { SchoolKind } from '../../src/lib/private-schools.ts';
import { ideas, pelita, powiis, srikdu, straits, wesley } from './pdfs.ts';
import { arrange, events, readCells, yearly, type Cell, type Read, type Span } from './shared.ts';

/** How a school publishes its calendar, and how to read it */
type Calendar =
	/** On the page itself, or in a file of its own for each year, which `file` gives the address of */
	| {
			kind: 'page';
			file?: (year: number) => string;
			parse: (html: string, start: number) => Span[];
	  }
	/** As a PDF the page links to, at an address that matches `link` and has the year in it */
	| { kind: 'pdf'; link: RegExp; parse: (pages: Cell[][], start: number) => Span[] }
	/** As a public Google Calendar, embedded in the page, or several, when it keeps one for each kind of day */
	| { kind: 'feed'; feed: string | string[] };

export type School = Calendar & {
	/** Names its file in data/schools */
	id: string;
	name: string;
	/** The page of its site that has its calendar, or links to it */
	page: string;
	/** An independent school's year is the calendar's, and its calendar marks its holidays as such */
	type: SchoolKind;
	/**
	 * For a site that refuses the scrape on GitHub: how to add its years by hand, which the
	 * scrape asks for when the year under way is missing
	 */
	byHand?: string;
};

const GOOGLE = 'https://calendar.google.com/calendar/ical';

/**
 * The international schools in Penang registered with the Ministry of Education, and the
 * Chinese independent schools that publish a calendar
 */
export const SCHOOLS: School[] = [
	{
		id: 'assumption',
		name: 'Assumption International Secondary School',
		page: 'https://assumption.edu.my/academic-calendar/',
		type: 'international',
		kind: 'page',
		parse: assumption
	},
	{
		id: 'dalat',
		name: 'Dalat International School',
		page: 'https://www.dalat.org/resources/calendar',
		type: 'international',
		kind: 'page',
		byHand: 'Copy them from its page, which only opens in a browser',
		parse: dalat
	},
	{
		id: 'fairview',
		name: 'Fairview International School Penang',
		page: 'https://fairview.edu.my/newsroom/event-calendar/',
		type: 'international',
		kind: 'feed',
		// the primary years of the Penang campus, its middle years have the same holidays
		feed: `${GOOGLE}/fairview.edu.my_47nuksg5gnpc1t1tcmc0gl6vn4%40group.calendar.google.com/public/basic.ics`
	},
	{
		id: 'ideas',
		name: 'Ideas International Secondary School',
		page: 'https://ideas.edu.my/',
		type: 'international',
		kind: 'pdf',
		link: /Academic-Year-Calendar/i,
		parse: ideas
	},
	{
		id: 'pelita',
		name: 'Pelita International School',
		page: 'https://www.pelitaschool.edu.my/admissions',
		type: 'international',
		kind: 'pdf',
		link: /Academic-Calendar/i,
		parse: pelita
	},
	{
		id: 'powiis',
		name: 'Prince of Wales Island International School',
		page: 'https://www.powiis.edu.my/term-dates/',
		type: 'international',
		kind: 'pdf',
		// not its boarding calendar
		link: /Term-Dates/i,
		parse: powiis
	},
	{
		id: 'scips',
		name: "St. Christopher's International Primary School",
		page: 'https://www.scips.org.my/school-life/academic-year-dates/',
		type: 'international',
		kind: 'page',
		parse: scips
	},
	{
		id: 'srikdu',
		name: 'Sri KDU International School Penang',
		page: 'https://srikdu.edu.my/penang/school-calendars/',
		type: 'international',
		kind: 'pdf',
		// not the Subang Jaya campus calendar the page also links to
		byHand: 'Run `pnpm scrape:schools srikdu` on your own machine and commit what it writes',
		link: /SIPG-Calendar/i,
		parse: srikdu
	},
	{
		id: 'stonyhurst',
		name: 'Stonyhurst International School Penang',
		page: 'https://www.stonyhurstpenang.edu.my/admissions/',
		type: 'international',
		kind: 'page',
		parse: stonyhurst
	},
	{
		id: 'straits',
		name: 'Straits International School Penang',
		page: 'https://www.penangsisgroup.edu.my/calendar',
		type: 'international',
		kind: 'pdf',
		link: /Academic.*Calendar/i,
		parse: straits
	},
	{
		id: 'tenby',
		name: 'Tenby International School Penang',
		page: 'https://www.tenby.edu.my/penang/calendar',
		type: 'international',
		kind: 'page',
		parse: tenby
	},
	{
		id: 'uplands',
		name: 'The International School of Penang (Uplands)',
		page: 'https://www.uplands.org/calendar/',
		type: 'international',
		kind: 'feed',
		// its parent key dates and events calendar
		feed: `${GOOGLE}/c_pd9mvi0k0bruqb9u5pc5eh3a9c%40group.calendar.google.com/public/basic.ics`
	},
	{
		id: 'wesley',
		name: 'Wesley Methodist School Penang (International)',
		page: 'https://penang-international.wms.edu.my/school-calendar/',
		type: 'international',
		kind: 'pdf',
		link: /Academic_Calendar/i,
		parse: wesley
	},
	{
		id: 'jitsin',
		name: 'Jit Sin Independent High School',
		page: 'https://www.jitsin-ind.edu.my/calendar/',
		type: 'independent',
		kind: 'feed',
		// its calendars of school holidays and of public holidays and days in lieu
		feed: [
			`${GOOGLE}/c_5c1db4cf26f9d0614d32d160059340df00176a7f9bfc59cc3060ab0d0f9834f3%40group.calendar.google.com/public/basic.ics`,
			`${GOOGLE}/c_0893cc4c0836e87fd91324294af14f1e047979606c33d6a7f79343b5457d0f7a%40group.calendar.google.com/public/basic.ics`
		]
	},
	{
		id: 'phortay',
		name: 'Phor Tay Private High School',
		page: 'https://phortay.edu.my/private/index.php/yearly-planner',
		type: 'independent',
		kind: 'page',
		// the text of the planner, which is otherwise pictures of its pages
		file: (year) =>
			`https://phortay.edu.my/private/planner/${year}/mobile/javascript/search_config.js`,
		parse: phortay
	}
];

/**
 * A school's academic year that starts in `start`, from its calendar as it was fetched: a
 * page's HTML, a PDF, or a calendar feed
 */
export async function readSchool(
	school: School,
	source: string | Uint8Array,
	start: number
): Promise<Read> {
	if (school.kind === 'pdf') {
		if (typeof source === 'string') throw new Error('its calendar should be a PDF');
		return arrange(start, school.parse(await readCells(source), start));
	}
	if (typeof source !== 'string') throw new Error('its calendar should be text');
	if (school.type === 'independent') {
		return yearly(
			start,
			school.kind === 'feed' ? events(source, start, true) : school.parse(source, start)
		);
	}
	return arrange(
		start,
		school.kind === 'feed' ? events(source, start) : school.parse(source, start)
	);
}

/**
 * The address of the year's PDF among a page's links, e.g. Academic-Calendar-2026-2027.pdf or
 * 2026_2027 Academic Calendar.pdf, or undefined when the page doesn't link to one
 */
export function findLink(html: string, page: string, link: RegExp, start: number) {
	const years = new RegExp(`${start}\\D{0,3}(?:20)?${(start + 1) % 100}(?!\\d)`);
	const hrefs = [...html.matchAll(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)].map(([, href]) =>
		decodeURI(href!.replace(/&amp;/g, '&'))
	);
	const found = hrefs.find((href) => link.test(href) && years.test(href));
	return found && new URL(encodeURI(found), page).href;
}
