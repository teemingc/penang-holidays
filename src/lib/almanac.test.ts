import { expect, test } from 'vitest';
import { leadsOf, monthsOf } from './almanac';
import type { Holiday } from './holidays';

const off = (date: string, name = 'Cuti'): Holiday => ({
	date,
	name,
	type: 'federal',
	tentative: false
});
const school = (date: string, endDate?: string, name = 'Cuti Penggal'): Holiday => ({
	...off(date, name),
	...(endDate && { endDate }),
	type: 'school'
});

test('lists the days off school either side of a holiday as one stretch, around it', () => {
	const [october] = monthsOf(
		[school('2027-10-27'), off('2027-10-28', 'Deepavali'), school('2027-10-29')],
		2027,
		'en'
	);
	expect(october!.name).toBe('October');
	expect(october!.holidays).toMatchObject([
		{ date: '2027-10-27', endDate: '2027-10-29', within: [{ name: 'Deepavali' }] }
	]);
});

test('leaves days off school apart when there is a school day between them', () => {
	const [october] = monthsOf([school('2027-10-26'), school('2027-10-28')], 2027, 'en');
	expect(october!.holidays).toHaveLength(2);
});

test('puts a holiday that runs on under each month of the year it touches, first in the later ones', () => {
	const months = monthsOf(
		[
			school('2026-12-20', '2027-01-03'),
			off('2027-03-01'),
			school('2027-02-27', '2027-03-07'),
			school('2027-12-04', '2028-01-02')
		],
		2027,
		'en'
	);
	expect(
		months.map(({ key, holidays }) => [key, ...holidays.map((h) => [h.date, h.from, h.into])])
	).toEqual([
		['2027-01', ['2026-12-20', true, false]],
		['2027-02', ['2027-02-27', false, true]],
		['2027-03', ['2027-02-27', true, false]],
		['2027-12', ['2027-12-04', false, true]]
	]);
});

test('marks the next day off work, today included, and never a school holiday', () => {
	const holidays = [off('2027-05-01'), school('2027-05-10'), off('2027-05-20'), off('2027-05-20')];
	const next = (today?: string) =>
		monthsOf(holidays, 2027, 'en', today).flatMap((m) =>
			m.holidays.filter((h) => h.next).map((h) => h.id)
		);
	expect(next()).toEqual([]);
	expect(next('2027-05-01')).toEqual(['2027-05-01.0']);
	expect(next('2027-05-02')).toEqual(['2027-05-20.0', '2027-05-20.1']);
});

test('leads with each day off work, after the one before it', () => {
	const leads = leadsOf([off('2027-05-01'), school('2027-05-10'), off('2027-05-20')], 'en');
	expect(leads.map(({ date, after }) => [date, after])).toEqual([
		['2027-05-01', undefined],
		['2027-05-20', '2027-05-01']
	]);
});
