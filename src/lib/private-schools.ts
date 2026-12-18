/**
 * What a private school is. An international school's year starts in August or September, a
 * Chinese independent school's in January, as a government school's does
 */
export type SchoolKind = 'international' | 'independent';

/** A holiday: its first day, and its last when it runs longer than a day */
export interface Span {
	name: string;
	date: string;
	endDate?: string;
}

/** A private school's year, as its calendar gives it */
export interface SchoolYear {
	/** The two years it runs across, e.g. `2026/2027`, or the one, e.g. `2027` */
	year: string;
	/** The breaks, and the public holidays and festivals the school lists as days off */
	holidays: Span[];
}

/** A file of data/schools: a private school's years, oldest first */
export interface SchoolFile {
	school: string;
	kind: SchoolKind;
	/** The page of the school's site its calendar is on */
	source: string;
	years: SchoolYear[];
}

export interface School extends Omit<SchoolFile, 'school'> {
	/** Names it in the API's paths, e.g. `tenby` */
	id: string;
	name: string;
}

// bundled at build time and only in a response when a request names the school
const files = import.meta.glob<SchoolFile>('/data/schools/*.json', {
	eager: true,
	import: 'default'
});

/** Every private school with a calendar, by id */
export const schools: School[] = Object.entries(files)
	.map(([path, { school, ...file }]) => ({
		id: path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
		name: school,
		...file
	}))
	.sort((a, b) => a.id.localeCompare(b.id));

export function getSchool(param: string): School | undefined {
	return schools.find((school) => school.id === param);
}

/** The calendar years a school's year runs across: 2026 and 2027 for `2026/2027` */
const across = ({ year }: SchoolYear) => year.split('/').map(Number);

/** A school's years that have days in a calendar year */
export function yearsIn(school: School, year: number): SchoolYear[] {
	return school.years.filter((y) => across(y).includes(year));
}

/** The calendar years a school has a calendar for */
export function calendarYears(school: School): number[] {
	return [...new Set(school.years.flatMap(across))].sort();
}
