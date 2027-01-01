import type { YearHolidays } from '../src/lib/holidays.ts';
import { translate } from '../src/lib/names.ts';

/**
 * A year's public holidays to paste into another app: one a line, like `2026-12-25, Christmas
 * Day`, in English, or Malay when there's no English name yet
 */
export function toCsv({ holidays }: YearHolidays): string {
	return holidays
		.filter((h) => h.type !== 'school')
		.map((h) => `${h.date}, ${translate(h.name, 'en') ?? h.name}\n`)
		.join('');
}
