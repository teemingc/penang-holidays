import { expect, test } from 'vitest';
import { toCsv } from './csv.ts';

test('lists the public holidays one a line, without the school holidays', () => {
	const holiday = { type: 'federal', tentative: false } as const;
	expect(
		toCsv({
			year: 2026,
			holidays: [
				{ ...holiday, date: '2026-12-04', name: 'Cuti Akhir Persekolahan', type: 'school' },
				{ ...holiday, date: '2026-12-25', name: 'Hari Krismas' },
				{ ...holiday, date: '2026-12-26', name: 'Hari Baharu' }
			]
		})
	).toBe('2026-12-25, Christmas Day\n2026-12-26, Hari Baharu\n');
});
