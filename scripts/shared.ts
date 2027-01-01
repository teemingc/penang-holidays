// What the scripts that read the state's and the ministry's sites have in common
import { writeFile } from 'node:fs/promises';
import type { Holiday } from '../src/lib/holidays.ts';

export const DATA_DIR = new URL('../data/', import.meta.url);

// The Penang portal returns HTTP 500 to clients without a browser user agent
export const USER_AGENT =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

export const MONTHS = [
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
export const WEEKDAYS = ['ahad', 'isnin', 'selasa', 'rabu', 'khamis', 'jumaat', 'sabtu'];

/** A year's holidays by date, a public holiday before a school holiday that starts the same day */
export const mergeHolidays = (holidays: Holiday[], school: Holiday[]): Holiday[] =>
	[...holidays, ...school].sort((a, b) => a.date.localeCompare(b.date));

export async function writeJson(file: URL, data: unknown) {
	await writeFile(file, JSON.stringify(data, null, '\t') + '\n');
}
