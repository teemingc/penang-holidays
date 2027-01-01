import { logRefusal, report } from './problems.ts';
import { readFile, writeFile } from 'node:fs/promises';
import type { Holiday, YearHolidays } from '../src/lib/holidays.ts';
import { translate } from '../src/lib/names.ts';
import { SCHOOL_SOURCE_URL, SOURCE_URL, schoolSourceUrls } from '../src/lib/source.ts';
import { toCsv } from './csv.ts';
import { parseHolidayPage } from './parse.ts';
import {
	hasFestivalDays,
	holidaysByHand,
	joinDays,
	readCalendar,
	readImage,
	schoolHolidays
} from './school.ts';

const DATA_DIR = new URL('../data/', import.meta.url);

// The Penang portal returns HTTP 500 to clients without a browser user agent
const USER_AGENT =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const requested = process.argv.slice(2).map(Number);

let published;
try {
	published = parseHolidayPage(new TextDecoder().decode((await fetchSource(SOURCE_URL)).body));
	if (published.length === 0) throw new Error('it lists no years');
} catch (error) {
	throw new Error(
		`The state's public holidays page couldn't be read (${error instanceof Error ? error.message : error}). If ${SOURCE_URL} has moved or changed, update SOURCE_URL in src/lib/source.ts or parseHolidayPage in scripts/parse.ts`,
		{ cause: error }
	);
}

// The years after the last one the portal lists, up to next year: the ministry's school calendar
// can come out before the state lists that year's public holidays
const latest = Math.max(...published.map((y) => y.year));
const upcoming = Array.from(
	{ length: Math.max(0, new Date().getFullYear() + 1 - latest) },
	(_, i) => latest + 1 + i
);

const wanted = requested.length ? requested : [...published.map((y) => y.year), ...upcoming];
const years: YearHolidays[] = [];

for (const wantedYear of wanted) {
	const year = published.find((y) => y.year === wantedYear) ?? { year: wantedYear, holidays: [] };
	const saved = await savedHolidays(year.year);
	const school = await scrapeSchoolHolidays(
		year.year,
		saved.filter((h) => h.type === 'school')
	);

	// a year the state's page has stopped listing keeps the public holidays it has
	if (year.holidays.length === 0) {
		year.holidays = saved.filter((h) => h.type !== 'school');
		if (year.holidays.length) {
			console.log(
				`::warning::${SOURCE_URL} doesn't list ${year.year}, so it keeps the public holidays it has`
			);
		}
	}

	if (year.holidays.length === 0) {
		if (school.length === 0) {
			const message = `${year.year} is not published yet, by the state or the ministry. The state has: ${published.map((y) => y.year).join(', ')}`;
			if (requested.length) throw new Error(message);
			if (year.year <= new Date().getFullYear()) {
				report(`There are no holidays for ${year.year}, and the year has begun. ${message}`);
			} else console.log(message);
			continue;
		}
		const message = `The state hasn't listed ${year.year}'s public holidays on ${SOURCE_URL} yet`;
		// by the time the year has begun they're out, maybe somewhere else
		if (year.year <= new Date().getFullYear()) {
			report(
				`${message}, and the year has begun. If they're out on another page, update SOURCE_URL in src/lib/source.ts`
			);
		} else console.log(message);
	}

	// by date, a public holiday before a school holiday that starts the same day
	year.holidays = [...year.holidays, ...school].sort((a, b) => a.date.localeCompare(b.date));
	years.push(year);

	await writeJson(`${year.year}.json`, year);
	// not while the state hasn't listed any, when it'd be empty
	const csv = toCsv(year);
	if (csv) await writeFile(new URL(`${year.year}.csv`, DATA_DIR), csv);
	console.log(
		`data/${year.year}.json: ${year.holidays.length - school.length} public holidays, ${school.length} school holidays`
	);
}

// the data is still written and pushed without them, but CI fails until they are added
const untranslated = new Set(
	years
		.flatMap((y) => y.holidays.map((h) => h.name))
		.filter((name) => !translate(name, 'en') || !translate(name, 'zh'))
);
for (const name of untranslated) {
	report(`No English or Chinese name for "${name}": add them to src/lib/names.ts`);
}

/** The holidays already in the year's file */
async function savedHolidays(year: number): Promise<Holiday[]> {
	const file = await readFile(new URL(`${year}.json`, DATA_DIR), 'utf8').catch(() => null);
	return file ? (JSON.parse(file) as YearHolidays).holidays : [];
}

/**
 * The year's school holidays from the ministry's calendars, or the existing ones when the year
 * has gone by. When the calendars can't be had, the days since added by hand join the existing
 */
async function scrapeSchoolHolidays(year: number, existing: Holiday[]): Promise<Holiday[]> {
	// a year gone by is over and done with, so its calendars are only fetched when it's asked for
	if (year < new Date().getFullYear() && !requested.includes(year)) return existing;
	// a press release can add a festival's days before the calendar is in, so those don't count
	const hasCalendar = existing.some((h) => !h.name.startsWith('Cuti Perayaan'));

	return (
		(await readSchoolCalendars(year, hasCalendar)) ??
		joinDays([...existing, ...holidaysByHand(year)])
	);
}

/**
 * The school holidays in the ministry's calendars for a year, or null when they can't be had. A
 * calendar the ministry hasn't put out yet isn't there: it redirects to a page of its site. That
 * counts as a problem from December of the year before, when it's usually out: by then it may
 * well be out under another name, as 2027's was. It's only a warning once the year's calendar is
 * in the data, so that a run fails for holidays that are missing and not for a site that's down
 */
async function readSchoolCalendars(year: number, hasCalendar: boolean): Promise<Holiday[] | null> {
	const calendars: string[][] = [];
	for (const url of schoolSourceUrls(year)) {
		try {
			calendars.push(await fetchCalendar(url));
		} catch (error) {
			if (hasCalendar) {
				console.log(
					`::warning::Couldn't check the ministry's ${year} school calendar for changes, so ${year} keeps the school holidays it has (${error})`
				);
				return null;
			}
			const message = `The ministry's ${year} school calendar isn't at ${url} (${error}). If it's out on ${SCHOOL_SOURCE_URL}, add its address to SESSION_YEARS in src/lib/source.ts`;
			if (Date.now() >= Date.UTC(year - 1, 11, 1)) report(message);
			else console.log(message);
			return null;
		}
	}

	try {
		const holidays = schoolHolidays(calendars, year);
		if (!hasFestivalDays(year)) {
			report(
				`${year}'s days off school for festivals aren't in yet. Copy them from the table of them in the calendar (Lampiran C) into BY_HAND in scripts/school.ts`
			);
		}
		return holidays;
	} catch (error) {
		report(
			`The ministry's ${year} school calendar couldn't be read: ${error instanceof Error ? error.message : error}. What was read of it is in the run's log. Fix how it's read in scripts/school.ts, or copy its breaks into BY_HAND there. Until then ${year} keeps the school holidays it had`
		);
		// folded in the log, to see what changed
		for (const [n, page] of calendars.flat().entries()) {
			if (page.trim() === '') continue;
			console.log(`::group::${year} calendar, page ${n + 1}\n${page}\n::endgroup::`);
		}
		return null;
	}
}

/** A calendar's pages: a PDF, or a picture of one page */
async function fetchCalendar(url: string): Promise<string[]> {
	const { type, body: file } = await fetchSource(url);

	if (type.includes('pdf')) return readCalendar(file);
	if (/^image\/(?:png|jpeg)/.test(type)) return [await readImage(file)];
	throw new Error(`it sent ${type || 'no content type'}, not a calendar`);
}

// The portal is slow and drops connections now and then, even partway through the body, so retry
// a few times
async function fetchSource(url: string, attempts = 4): Promise<{ type: string; body: Uint8Array }> {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { 'user-agent': USER_AGENT },
				signal: AbortSignal.timeout(180_000)
			});

			if (!response.ok) {
				await logRefusal(response);
				throw new Error(`${url} responded with HTTP ${response.status}`);
			}

			return {
				type: response.headers.get('content-type') ?? '',
				body: new Uint8Array(await response.arrayBuffer())
			};
		} catch (error) {
			if (attempt >= attempts) throw error;

			console.warn(`Attempt ${attempt} failed (${error}), retrying in ${attempt * 10}s`);
			await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
		}
	}
}

async function writeJson(file: string, data: unknown) {
	await writeFile(new URL(file, DATA_DIR), JSON.stringify(data, null, '\t') + '\n');
}
