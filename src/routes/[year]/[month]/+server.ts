import { getYear } from '#lib/holidays.js';
import { yearsIn } from '#lib/private-schools.js';
import { chooseLanguage } from '#lib/server/language.js';
import {
	chooseSchool,
	chooseTypes,
	inMonth,
	json,
	languageNotFound,
	named,
	schoolNotFound,
	schoolYearNotFound,
	typeNotFound,
	yearNotFound
} from '#lib/server/response.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url, request }) => {
	const year = getYear(params.year);
	if (!year) return yearNotFound(params.year);

	const month = Number(params.month);
	if (!/^\d{1,2}$/.test(params.month) || month < 1 || month > 12) {
		return json({ error: 'Month must be between 1 and 12' }, 400);
	}

	const chosen = chooseLanguage(url, request.headers);
	if (!chosen) return languageNotFound();

	const types = chooseTypes(url);
	if (!types) return typeNotFound();

	const school = chooseSchool(url);
	if (school === null) return schoolNotFound();
	if (school && yearsIn(school, year.year).length === 0) return schoolYearNotFound(school, year);

	return named(inMonth(year, month, chosen.language, types, school), chosen);
};
