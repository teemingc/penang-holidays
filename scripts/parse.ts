import { parse, type HTMLElement } from 'node-html-parser';
import type { Holiday, HolidayType, YearHolidays } from '../src/lib/holidays.ts';

const MONTHS = [
	'januari',
	'februari',
	'mac',
	'april',
	'mei',
	'jun',
	'julai',
	'ogos',
	'september',
	'oktober',
	'november',
	'disember'
];

// Same order as `Date.prototype.getUTCDay`
const WEEKDAYS = ['ahad', 'isnin', 'selasa', 'rabu', 'khamis', 'jumaat', 'sabtu'];

const DATE_PATTERN = new RegExp(
	`(\\d{1,2})\\s*(${MONTHS.join('|')})\\b\\s*\\(?\\s*(${WEEKDAYS.join('|')})?`,
	'gi'
);

const TAB_LABEL_PATTERN = /Cuti Umum Tahun\s+(\d{4})/i;
const SECTION_PATTERN = /HARI KELEPASAN AM\s*\((PERSEKUTUAN|NEGERI)\)/i;
const TENTATIVE_PATTERN = /\(\s*\*\s*\)/;
const DAY_COUNT_PATTERN = /\(\s*\d+\s*hari\s*\)/i;

// matches ['03-10','Hari Raya Puasa','P',1] where the 1 marks a tentative holiday
const SCRIPT_HOLIDAY_PATTERN =
	/\[\s*'(\d{2}-\d{2})'\s*,\s*'([^']+)'\s*,\s*'([PNG])'\s*(?:,\s*([01])\s*)?\]/g;
const SCRIPT_DATE_PATTERN = /'\d{2}-\d{2}'/g;

// G is a replacement day, which the portal lists with the federal holidays
const SCRIPT_TYPES: Record<string, HolidayType> = { P: 'federal', N: 'state', G: 'federal' };

/**
 * Parses every "Cuti Umum Tahun {year}" tab on the portal's public holiday page.
 */
export function parseHolidayPage(html: string): YearHolidays[] {
	const root = parse(html);
	const years: YearHolidays[] = [];

	for (const link of root.querySelectorAll('a[href^="#sppb-tab-"]')) {
		const label = link.text.match(TAB_LABEL_PATTERN);
		if (!label?.[1]) continue;

		const year = Number(label[1]);
		const pane = root.getElementById(link.getAttribute('href')!.slice(1));
		if (!pane) throw new Error(`Could not find the tab content for ${year}`);

		const tables = parseYear(pane, year);
		const holidays = tables.length > 0 ? tables : parseScript(pane, year);
		if (holidays.length === 0) throw new Error(`Found no holidays in the ${year} tab`);

		years.push({ year, holidays });
	}

	return years.sort((a, b) => a.year - b.year);
}

function parseYear(pane: HTMLElement, year: number): Holiday[] {
	const holidays: Holiday[] = [];

	for (const table of pane.querySelectorAll('table')) {
		if (!SECTION_PATTERN.test(table.text)) continue;

		let type: HolidayType | null = null;

		for (const row of table.querySelectorAll('tr')) {
			const cells = row.querySelectorAll('td');

			if (cells.length < 3) {
				const section = row.text.match(SECTION_PATTERN)?.[1];
				type = section ? (section.toUpperCase() === 'NEGERI' ? 'state' : 'federal') : null;
				continue;
			}

			const rowType = type;
			if (!rowType) continue;

			const names = lines(cells[0]!);
			const dates = parseDates(cells[cells.length - 1]!.text, year);
			if (dates.length === 0) continue;

			if (names.length !== dates.length && names.length !== 1) {
				throw new Error(
					`Could not pair names with dates in ${year}: ${JSON.stringify(names)} / ${JSON.stringify(dates)}`
				);
			}

			dates.forEach((date, i) => {
				const raw = names.length === 1 ? names[0]! : names[i]!;
				const name =
					names.length === 1 && dates.length > 1 ? raw.replace(DAY_COUNT_PATTERN, '') : raw;

				holidays.push({
					date,
					name: clean(name.replace(TENTATIVE_PATTERN, '')),
					type: rowType,
					tentative: TENTATIVE_PATTERN.test(raw)
				});
			});
		}
	}

	return holidays.sort((a, b) => a.date.localeCompare(b.date));
}

/** reads a tab whose holidays are drawn in the browser by an inline script */
function parseScript(pane: HTMLElement, year: number): Holiday[] {
	const script = pane
		.querySelectorAll('script')
		.map((element) => element.textContent)
		.join('\n');

	const holidays = [...script.matchAll(SCRIPT_HOLIDAY_PATTERN)].map(
		([, date, name, type, tentative]): Holiday => ({
			date: `${year}-${date}`,
			name: clean(name!),
			type: SCRIPT_TYPES[type!]!,
			tentative: tentative === '1'
		})
	);

	// a holiday written another way would otherwise go missing silently
	const dates = script.match(SCRIPT_DATE_PATTERN)?.length ?? 0;
	if (holidays.length !== dates) {
		throw new Error(`Read ${holidays.length} of the ${dates} holidays in the ${year} tab's script`);
	}

	return holidays.sort((a, b) => a.date.localeCompare(b.date));
}

function lines(cell: HTMLElement): string[] {
	return cell.structuredText
		.split('\n')
		.map(clean)
		.filter((line) => line !== '' && line !== '-');
}

function clean(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

/**
 * Finds every `{day} {month} ({weekday})` in a cell, checking the weekday when one is given
 * so a mis-paired or mistyped row fails loudly instead of producing a wrong date.
 */
export function parseDates(text: string, year: number): string[] {
	const dates: string[] = [];

	for (const [match, day, month, weekday] of text.matchAll(DATE_PATTERN)) {
		const monthIndex = MONTHS.indexOf(month!.toLowerCase());
		const date = new Date(Date.UTC(year, monthIndex, Number(day)));

		if (date.getUTCMonth() !== monthIndex) {
			throw new Error(`Invalid date "${clean(match)}" in ${year}`);
		}

		if (weekday && WEEKDAYS[date.getUTCDay()] !== weekday.toLowerCase()) {
			throw new Error(
				`"${clean(match)}" in ${year} is a ${WEEKDAYS[date.getUTCDay()]}, not a ${weekday}`
			);
		}

		dates.push(date.toISOString().slice(0, 10));
	}

	return dates;
}
