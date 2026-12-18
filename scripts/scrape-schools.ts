import { report } from './problems.ts';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fetchSource } from './fetch.ts';
import { SCHOOLS, findLink, readSchool, type School } from './schools/index.ts';
import type { SchoolFile } from '../src/lib/private-schools.ts';

const DATA_DIR = new URL('../data/schools/', import.meta.url);

// the academic year under way and the one after, which some schools publish early
const today = new Date();
const current = today.getFullYear() - (today.getMonth() < 7 ? 1 : 0);

const only = process.argv.slice(2);
await mkdir(DATA_DIR, { recursive: true });

for (const school of SCHOOLS) {
	if (only.length && !only.includes(school.id)) continue;

	const file = new URL(`${school.id}.json`, DATA_DIR);
	const existing = await readFile(file, 'utf8').catch(() => null);
	const years = new Map(
		(existing ? (JSON.parse(existing) as SchoolFile).years : []).map((y) => [y.year, y])
	);

	let fetched: Fetched;
	try {
		fetched = await fetchCalendar(school);
	} catch (error) {
		const message = `${school.name}'s calendar couldn't be fetched (${error instanceof Error ? error.message : error})`;
		// the site of Dalat only answers a browser so its years are added by hand
		if (school.id === 'dalat') {
			console.log(`${message}, as expected`);
			if (!years.has(`${current}/${current + 1}`)) {
				report(
					`Dalat's ${current}/${current + 1} dates aren't in data/schools/dalat.json. Copy them from ${school.page}, which only opens in a browser`
				);
			}
		} else report(`${message}. If ${school.page} has moved, update it in scripts/schools/index.ts`);
		continue;
	}

	// the year of an independent school is the calendar year
	const first = school.type === 'independent' ? today.getFullYear() : current;
	for (const start of [first, first + 1]) {
		const label = school.type === 'independent' ? `${start}` : `${start}/${start + 1}`;
		try {
			const { terms, ...year } = await readSchool(school, await fetched(start), start);
			// a feed has little of a far off year, its first day and a holiday or two
			if (start > first && terms.length === 1 && !terms[0]!.endDate) {
				throw new Error('it only has its first day so far');
			}
			years.set(year.year, year);
			console.log(`data/schools/${school.id}.json: ${year.year}, ${year.holidays.length} holidays`);
		} catch (error) {
			const message = `${school.name}'s ${label} calendar couldn't be read from ${school.page}: ${error instanceof Error ? error.message : error}`;
			// next year is often not out yet
			if (start > first) console.log(message);
			else
				report(
					`${message}. Fix how it's read in scripts/schools, or where it's looked for in scripts/schools/index.ts. Until then it keeps the years it had`
				);
		}
	}

	if (years.size === 0) continue;
	const data: SchoolFile = {
		school: school.name,
		kind: school.type,
		source: school.page,
		years: [...years.values()].sort((a, b) => a.year.localeCompare(b.year))
	};
	await writeFile(file, JSON.stringify(data, null, '\t') + '\n');
}

/** Gives a school's calendar for the academic year that starts in a year */
type Fetched = (start: number) => Promise<string | Uint8Array>;

/**
 * A school's page or calendar feed, which has every year it publishes, or for a school that
 * puts each year in a PDF, the page that links to them
 */
async function fetchCalendar(school: School): Promise<Fetched> {
	// the refusal from Dalat is not a dropped connection so a retry only adds a wait
	const attempts = school.id === 'dalat' ? 1 : 2;
	const get = async (url: string) => (await fetchSource(url, attempts)).text();
	if (school.kind === 'feed') {
		const feeds = await Promise.all([school.feed].flat().map(get));
		return async () => feeds.join('\n');
	}
	if (school.kind === 'page' && school.file) return (start) => get(school.file!(start));

	const text = await get(school.page);
	if (school.kind !== 'pdf') return async () => text;

	return async (start) => {
		const link = findLink(text, school.page, school.link, start);
		if (!link) throw new Error(`the page links to no PDF for ${start}/${start + 1}`);
		return new Uint8Array(await (await fetchSource(link, 2)).arrayBuffer());
	};
}
