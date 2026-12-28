// The API's responses, from the holidays in src/lib/holidays.ts
import { dev } from '$app/env';
import {
	getYear,
	HOLIDAY_TYPES,
	years,
	type Holiday,
	type HolidayType,
	type YearHolidays
} from '../holidays.js';
import { LANGUAGES, TAGS, type Language } from '../languages.js';
import { nameIn, type Chosen } from './language.js';
import { calendarYears, getSchool, schools, yearsIn, type School } from '../private-schools.js';

const EVERY: HolidayType[] = [...HOLIDAY_TYPES];

/** ?type= as a comma-separated list if given, else every type, undefined for an unknown type */
export function chooseTypes(url: URL): HolidayType[] | undefined {
	const type = url.searchParams.get('type');
	if (type === null) return EVERY;

	const types = type.split(',');
	return types.every((t): t is HolidayType => HOLIDAY_TYPES.includes(t as HolidayType))
		? types
		: undefined;
}

/**
 * A year's holidays of the types asked for, after any that started the year before and run into
 * it, as a school holiday over the new year does. With a private school, its own holidays are
 * the school holidays, in place of the government schools'
 */
function during(year: YearHolidays, types: HolidayType[], school?: School): Holiday[] {
	const before = getYear(String(year.year - 1))?.holidays ?? [];
	const [first, last] = [`${year.year}-01-01`, `${year.year}-12-31`];
	const holidays = [
		...before.filter((h) => h.endDate && h.endDate >= first),
		...year.holidays
	].filter((h) => types.includes(h.type) && !(school && h.type === 'school'));
	if (!school || !types.includes('school')) return holidays;

	const own = school.years
		.flatMap((y) => y.holidays)
		.filter((h) => h.date <= last && (h.endDate ?? h.date) >= first)
		.map(({ name, date, endDate }): Holiday => {
			return { date, ...(endDate && { endDate }), name, type: 'school', tentative: false };
		});
	return [...holidays, ...own].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Says whose school holidays a response has, and which of the school's years they're from: a
 * calendar year has the end of one and the start of the next, which may not be out yet
 */
function about(school: School | undefined, year: YearHolidays) {
	if (!school) return {};
	const { id, name, kind, source } = school;
	const years = yearsIn(school, year.year).map((y) => y.year);
	return { school: { id, name, kind, source, years } };
}

/** The body of `GET /{year}`; the year's already in the path, so it isn't repeated */
export function inYear(
	year: YearHolidays,
	language: Language = 'en',
	types = EVERY,
	school?: School
) {
	return {
		holidays: during(year, types, school).map((h) => nameIn(h, language)),
		...about(school, year)
	};
}

/**
 * The body of `GET /{year}/{month}`, without the year and month the path already gives.
 * A holiday that runs longer than a day is in every month it touches
 */
export function inMonth(
	year: YearHolidays,
	month: number,
	language: Language = 'en',
	types = EVERY,
	school?: School
) {
	const prefix = `${year.year}-${String(month).padStart(2, '0')}-`;
	const [first, last] = [`${prefix}01`, `${prefix}31`];
	return {
		holidays: during(year, types, school)
			.filter((h) => h.date <= last && (h.endDate ?? h.date) >= first)
			.map((h) => nameIn(h, language)),
		...about(school, year)
	};
}

export function yearNotFound(param: string): Response {
	if (!/^\d{4}$/.test(param)) {
		return json({ error: 'Use /{year} or /{year}/{month}, e.g. /2026 or /2026/3' }, 404);
	}

	return json({ error: `${param} is not available`, years: years.map((y) => y.year) }, 404);
}

/**
 * ?school= if given: a private school, whose own holidays then stand in for the government
 * schools'. Null for a school that isn't here
 */
export function chooseSchool(url: URL): School | null | undefined {
	const id = url.searchParams.get('school');
	return id === null ? undefined : (getSchool(id) ?? null);
}

export function schoolNotFound(): Response {
	return json({ error: `school must be one of ${schools.map((s) => s.id).join(', ')}` }, 400);
}

/** For a year none of the school's calendars has a day in */
export function schoolYearNotFound(school: School, year: YearHolidays): Response {
	return json(
		{
			error: `${school.name} has no calendar for ${year.year}`,
			years: calendarYears(school).filter((y) => getYear(String(y)))
		},
		404
	);
}

export function languageNotFound(): Response {
	return json({ error: `lang must be one of ${LANGUAGES.join(', ')}` }, 400);
}

export function typeNotFound(): Response {
	return json({ error: `type must be one or more of ${HOLIDAY_TYPES.join(', ')}` }, 400);
}

/** a negotiated language sets Vary so the cache keeps a copy per Accept-Language value */
export function named(body: unknown, { language, negotiated }: Chosen): Response {
	const response = json(body);
	response.headers.set('content-language', TAGS[language]);
	if (negotiated) response.headers.set('vary', 'Accept-Language');
	return response;
}

// Cloudflare's cache (see wrangler.jsonc) and browsers reuse a successful response for an hour,
// so a scrape that changes the data shows up within the hour.
// Errors aren't cached, so a year that gets published shows up straight away.
// the dev server caches nothing so changes show up on the next request
const CACHE_CONTROL = dev ? 'no-store' : 'public, max-age=3600';

export function json(body: unknown, status = 200): Response {
	return Response.json(body, {
		status,
		headers: {
			'access-control-allow-origin': '*',
			'cache-control': status === 200 ? CACHE_CONTROL : 'no-store'
		}
	});
}
