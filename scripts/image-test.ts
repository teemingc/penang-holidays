// Temporary: reads Kalendar Akademik Tahun 2027 as pictures, to check readImage
import { readFile } from 'node:fs/promises';
import { readImage, schoolHolidays } from './school.ts';

for (const set of process.argv.slice(2)) {
	const [name, ...files] = set.split(',');
	try {
		const pages = await Promise.all(files.map(async (f) => readImage(new Uint8Array(await readFile(f)))));
		const holidays = schoolHolidays([pages], 2027).filter((h) => !h.name.includes('Perayaan'));
		console.log(name, JSON.stringify(holidays.map((h) => [h.name, h.date, h.endDate])));
	} catch (error) {
		console.log(name, 'FAILED', (error as Error).message);
	}
}
