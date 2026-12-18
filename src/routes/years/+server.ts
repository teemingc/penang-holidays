import { years } from '#lib/holidays.js';
import { calendarYears } from '#lib/private-schools.js';
import { chooseSchool, json, schoolNotFound } from '#lib/server/response.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const school = chooseSchool(url);
	if (school === null) return schoolNotFound();

	const has = school && calendarYears(school);
	return json({ years: years.map((y) => y.year).filter((year) => !has || has.includes(year)) });
};
