import { fetchSource } from './fetch.ts';
for (const url of [
	'https://www.scips.org.my/school-life/academic-year-dates/',
	'https://www.stonyhurstpenang.edu.my/admissions/',
	'https://phortay.edu.my/private/planner/2026/mobile/javascript/search_config.js',
	'https://phortay.edu.my/private/planner/2027/mobile/javascript/search_config.js'
]) {
	try {
		const response = await fetchSource(url, 1);
		const text = await response.text();
		console.log(url, response.status, response.url, text.length);
		console.log([...response.headers].filter(([k]) => /server|cf-|x-|via|content-type/i.test(k)).map((h) => h.join('=')).join(' | '));
		console.log(text.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 500));
	} catch (error) {
		console.log(url, String(error));
	}
}
