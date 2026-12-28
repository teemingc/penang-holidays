import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { SCHOOLS, findLink, readSchool, type School } from './schools/index.ts';
import { tenby } from './schools/pages.ts';
import { straits } from './schools/pdfs.ts';
import { arrange, events, yearly, type Cell } from './schools/shared.ts';

type Dates = [name: string, date: string, endDate?: string][];

// calendars as the sites had them on 18 Dec 2026, pages trimmed of head, scripts and styles
// start is the calendar year the fixture of an independent school is for
const EXPECTED: Record<string, { start?: number; holidays: Dates }> = {
	assumption: {
		holidays: [
			['National Day', '2026-08-31'],
			['Malaysia Day', '2026-09-16'],
			['Deepavali (Replacement)', '2026-11-09'],
			['Christmas', '2026-12-25'],
			['New Year', '2027-01-01'],
			['Thaipusam', '2027-01-22'],
			['Nuzul Al-Quran', '2027-02-24'],
			['Hari Raya Aidilfitri', '2027-03-10', '2027-03-11'],
			['Hari Raya Haji', '2027-05-17'],
			['Wesak Day', '2027-05-20'],
			["Agong's Birthday", '2027-06-07'],
			['Penang World Heritage Day', '2027-07-07']
		]
	},
	dalat: {
		holidays: [
			['Semester 1 Break', '2026-10-12', '2026-10-19'],
			['End of Semester 1 Break', '2026-12-18', '2027-01-12'],
			['Semester 2 Break', '2027-03-22', '2027-03-29']
		]
	},
	fairview: {
		holidays: [
			["Prophet Muhammad's Birthday", '2026-08-25'],
			['Merdeka Day', '2026-08-31'],
			['Malaysia Day', '2026-09-16'],
			['School holiday', '2026-10-05', '2026-10-09'],
			['School holiday (Deepavali)', '2026-11-06', '2026-11-10'],
			['School holiday', '2026-12-21', '2027-01-08'],
			['Thaipusam', '2027-01-22'],
			['School Holiday (CNY)', '2027-02-05', '2027-02-09'],
			['Nuzul Al Quran', '2027-02-24'],
			['School Holiday (Hari Raya)', '2027-03-08', '2027-03-12'],
			['School holiday', '2027-04-05', '2027-04-09'],
			['School holiday', '2027-05-17', '2027-05-21'],
			["Agong's Birthday", '2027-06-07'],
			['In Lieu', '2027-06-08'],
			['School holiday', '2027-06-28', '2027-07-30']
		]
	},
	ideas: {
		holidays: [
			['End of Term 1 Break', '2026-12-05', '2027-01-03'],
			['End of Term 2 Break', '2027-04-03', '2027-04-18'],
			['End of Academic Year Break', '2027-07-22', '2027-09-06']
		]
	},
	pelita: {
		holidays: [
			['Malaysia Day - Public Holiday', '2026-09-16'],
			['Mid-Term 1 Break', '2026-10-17', '2026-10-25'],
			['Deepavali Holiday - Public Holiday', '2026-11-09'],
			['End of Term 1 Break', '2026-12-12', '2027-01-03'],
			['Thaipusam - Public Holiday', '2027-01-22'],
			['Mid-Term 2 Break', '2027-02-06', '2027-02-14'],
			['Nuzul Al-Quran - Public Holiday', '2027-02-24'],
			['Hari Raya Aidilfitri - Public Holiday', '2027-03-10', '2027-03-11'],
			['Term 2 Break', '2027-04-03', '2027-04-18'],
			['Hari Raya Haji - Public Holiday', '2027-05-17'],
			['Wesak Day - Public Holiday', '2027-05-20'],
			['Mid-Term 3 Break', '2027-05-29', '2027-06-07'],
			['Georgetown World Heritage Day - Public Holiday', '2027-07-07'],
			['End of Term 3 Break', '2027-07-17', '2027-08-31']
		]
	},
	powiis: {
		holidays: [
			['Merdeka Day Holiday', '2026-08-31'],
			['Malaysia Day Holiday', '2026-09-16'],
			['Half term break', '2026-10-19', '2026-10-23'],
			['Deepavali Holiday Replacement', '2026-11-09'],
			['End of Term 1 Break', '2026-12-12', '2027-01-04'],
			['Thaipusam Holiday', '2027-01-22'],
			['Chinese New Year Holiday / Half term break', '2027-02-06', '2027-02-14'],
			['Nuzul Al-Quran Holiday', '2027-02-24'],
			['Hari Raya Aidilfitri Holiday', '2027-03-10', '2027-03-12'],
			['Good Friday', '2027-03-26'],
			['End of Term 2 Break', '2027-04-17', '2027-05-02'],
			['Hari Raya Haji Holiday', '2027-05-17'],
			["Agong's Birthday/Awal Muharram replacement", '2027-06-07'],
			['Georgetown World Heritage City Day', '2027-07-07']
		]
	},
	scips: {
		holidays: [
			['Half Term', '2026-10-19', '2026-10-23'],
			['End of Term 1 Break', '2026-12-12', '2027-01-04'],
			['Pause', '2027-02-05'],
			['Pause', '2027-03-12'],
			['End of Term 2 Break', '2027-03-27', '2027-04-12'],
			['Half Term', '2027-05-17', '2027-05-21']
		]
	},
	srikdu: {
		holidays: [
			["Prophet Muhammad's Birthday", '2026-08-25'],
			['Merdeka Day', '2026-08-31'],
			['Malaysia Day', '2026-09-16'],
			['Term 1 half-term break', '2026-10-12', '2026-10-16'],
			['Deepavali Holiday', '2026-11-06', '2026-11-10'],
			['Term 1 break', '2026-12-14', '2027-01-03'],
			['Thaipusam', '2027-01-22'],
			['Chinese New Year Holiday', '2027-02-05', '2027-02-09'],
			['Term 2 half-term break', '2027-02-22', '2027-02-26'],
			['Hari Raya Aidilfitri', '2027-03-10', '2027-03-11'],
			['Raya Holiday', '2027-03-12'],
			['Term 2 break', '2027-04-12', '2027-04-16'],
			['Hari Raya Haji', '2027-05-17'],
			['Wesak Day', '2027-05-20'],
			["The Yang di-Pertuan Agong's Birthday & Awal Muharram In Lieu", '2027-06-07'],
			['Term 3 break', '2027-07-01', '2027-08-16']
		]
	},
	stonyhurst: {
		holidays: [
			['Half Term Break', '2026-10-12', '2026-10-16'],
			['Winter Holiday', '2026-12-14', '2027-01-01'],
			['Half Term Break', '2027-02-08', '2027-02-12'],
			['Spring Holiday', '2027-04-05', '2027-04-16'],
			['Half Term Break', '2027-05-17', '2027-05-21'],
			['Summer Holiday', '2027-07-07', '2027-08-22']
		]
	},
	straits: {
		holidays: [
			['Merdeka Day (PH)', '2026-08-31'],
			['Malaysia Day (PH)', '2026-09-16'],
			['MidTerm Break', '2026-10-10', '2026-10-18'],
			['Deepavali / Deepavali Replacement (PH)', '2026-11-06', '2026-11-09'],
			['End of Term 1 Break', '2026-12-11', '2027-01-04'],
			['Thaipusam (PH)', '2027-01-22'],
			['Chinese New Year Holiday', '2027-02-05', '2027-02-08'],
			['Nuzul Al-Quran (PH)', '2027-02-24'],
			['MidTerm Break', '2027-03-06', '2027-03-14'],
			['End of Term Break (School holiday)', '2027-04-17', '2027-04-25'],
			['Hari Raya Haji (PH)', '2027-05-17'],
			['Wesak day (PH)', '2027-05-20'],
			["Agong's Birthday (PH)", '2027-06-07'],
			['Awal Muharram Replacement (PH)', '2027-06-08'],
			['Georgetown Heritage Day (PH)', '2027-07-07']
		]
	},
	tenby: {
		holidays: [
			['National Day Holiday', '2026-08-31'],
			['Malaysia Day Holiday', '2026-09-16'],
			['Mid Term Break', '2026-10-05', '2026-10-09'],
			['Deepavali Holiday', '2026-11-09', '2026-11-10'],
			['End of Term 1 Break', '2026-12-11', '2027-01-04'],
			['Thaipusam Holiday', '2027-01-22'],
			['Lunar New Year Holiday', '2027-02-05', '2027-02-08'],
			['Nuzul Al Quran Holiday', '2027-02-24'],
			['Mid Term Break', '2027-03-08', '2027-03-12'],
			['End of Term 2 Break', '2027-04-10', '2027-04-18'],
			['Mid Term Break', '2027-05-17', '2027-05-21'],
			['Agong Birthday Holiday/ Awal Muharam Replacement Holiday', '2027-06-07'],
			['Penang Heritage Day Holiday', '2027-07-07']
		]
	},
	uplands: {
		holidays: [
			['PH: Merdeka Day', '2026-08-31'],
			['PH: Malaysia Day', '2026-09-16'],
			['School Holidays', '2026-10-19', '2026-10-23'],
			['PH: Deepavali Day', '2026-11-09'],
			["School closed (Teacher's PD Day)", '2026-11-10'],
			['School Holidays', '2026-12-14', '2027-01-01'],
			['School Holidays', '2027-02-05'],
			['Replacement PH: Chinese New Year', '2027-02-08'],
			['PH: Nurul Al Quran', '2027-02-24'],
			['*PH: Hari Raya Aidilfitri', '2027-03-10', '2027-03-11'],
			['School Holiday', '2027-03-12'],
			['School Holidays', '2027-04-05', '2027-04-16'],
			['*PH: Hari Raya Haji', '2027-05-17'],
			["PH: Agong's Birthday", '2027-06-07']
		]
	},
	wesley: {
		holidays: [
			['Prophet Muhammad Birthday', '2026-08-25'],
			['PH - Merdeka Day', '2026-08-31'],
			['PH - Malaysia Day', '2026-09-16'],
			['Mid-semester break', '2026-11-05', '2026-11-11'],
			['Semester Break', '2026-12-19', '2027-01-10'],
			['PH - Thaipusam', '2027-01-22'],
			['CNY Break', '2027-02-05', '2027-02-14'],
			['PH - Nuzul Al-Quran', '2027-02-24'],
			['PH - Hari Raya Aidilfitri', '2027-03-10', '2027-03-11'],
			['Good Friday', '2027-03-26'],
			['Mid Semester Break', '2027-04-24', '2027-05-02'],
			['PH -Hari Raya Haji', '2027-05-17'],
			['PH - Wesak Day', '2027-05-20'],
			["PH - DYMM Agung's Birthday", '2027-06-07'],
			['PH - Replacement', '2027-06-08'],
			['Summer Break', '2027-06-26', '2027-08-01']
		]
	},
	jitsin: {
		start: 2027,
		holidays: [
			['大宝森节', '2027-01-22'],
			['Cuti Tambahan KPM', '2027-02-05'],
			['补假', '2027-02-08'],
			['Cuti Tambahan KPM', '2027-02-09', '2027-02-12'],
			['可兰经降世日', '2027-02-24'],
			['学校假期', '2027-03-06', '2027-03-14'],
			['清明节特假', '2027-04-05'],
			['特假', '2027-04-26'],
			['哈芝节', '2027-05-17'],
			['Cuti Tambahan KPM', '2027-05-18', '2027-05-19'],
			['卫塞节', '2027-05-20'],
			['Cuti Tambahan KPM', '2027-05-21'],
			['学校假期', '2027-05-22', '2027-06-06'],
			['国家元首诞辰', '2027-06-07'],
			['补假', '2027-06-08'],
			['乔治市世遗日', '2027-07-07'],
			['补假', '2027-08-16'],
			['学校假期', '2027-08-28', '2027-09-05'],
			['中秋节特假', '2027-09-15'],
			['马来西亚日', '2027-09-16'],
			['Cuti Tambahan KPM', '2027-10-27'],
			['屠妖节', '2027-10-28'],
			['Cuti Tambahan KPM', '2027-10-29'],
			['学校假期', '2027-12-04', '2027-12-31']
		]
	},
	phortay: {
		start: 2026,
		holidays: [
			['学校假期', '2026-01-01', '2026-01-11'],
			['大宝森节(补假)', '2026-02-02'],
			['教育部特批假期：除夕', '2026-02-16'],
			['公共假期：华人农历新年 [年初一]', '2026-02-17'],
			['公共假期：华人农历新年 [年初二]', '2026-02-18'],
			['教育部特批假期：华人农历新年 [年初三]', '2026-02-19'],
			['教育部特批假期：华人农历新年 [年初四]', '2026-02-20'],
			['教育部特批假期：开斋节', '2026-03-19', '2026-03-20'],
			['学校假期', '2026-03-21', '2026-03-29'],
			['公共假期：劳动节', '2026-05-01'],
			['学校假期', '2026-05-23', '2026-06-07'],
			['公共假期：回历元旦', '2026-06-17'],
			['公共假期：槟城乔治市世界遗产日', '2026-07-07'],
			['公共假期：回教先知默罕默德诞辰', '2026-08-25'],
			['学校假期', '2026-09-01', '2026-09-06'],
			['公共假期：马来西亚日', '2026-09-16'],
			['屠妖节(补假)', '2026-11-09'],
			['教育部特批假期：屠妖节', '2026-11-10'],
			['学校假期', '2026-12-05', '2026-12-31']
		]
	}
};

const EXTENSIONS = { page: 'html', pdf: 'pdf', feed: 'ics' };

async function read(school: School, start: number) {
	// kept as text so the linter leaves it alone
	const extension = 'file' in school && school.file ? 'txt' : EXTENSIONS[school.kind];
	const file = new URL(`fixtures/schools/${school.id}.${extension}`, import.meta.url);
	const source =
		school.kind === 'pdf' ? new Uint8Array(await readFile(file)) : await readFile(file, 'utf8');
	return readSchool(school, source, start);
}

const spans = (dates: Dates) =>
	dates.map(([name, date, endDate]) => ({ name, date, ...(endDate && { endDate }) }));

test.for(SCHOOLS)("reads $name's holidays", async (school) => {
	const { start = 2026, holidays } = EXPECTED[school.id]!;
	expect(await read(school, start)).toMatchObject({
		year: school.type === 'independent' ? `${start}` : '2026/2027',
		holidays: spans(holidays)
	});
});

test.for(SCHOOLS)("doesn't take $name's calendar for another year's", async (school) => {
	await expect(read(school, 2029)).rejects.toThrow();
});

test("finds the year's PDF among a page's links", () => {
	const html = `
		<a href="/wp-content/uploads/2026/08/POWIIS-Balik-Pulau_Boarding-Calendar-2026-2027.pdf">
		<a href="/wp-content/uploads/2026/11/POWIIS_2027-2028-Term-Dates.pdf">
		<a href="/MY%20-%20Straits%20Penang/Calendar/2026_2027%20Term-Dates.pdf">`;
	const page = 'https://example.com/term-dates/';

	expect(findLink(html, page, /Term-Dates/i, 2026)).toBe(
		'https://example.com/MY%20-%20Straits%20Penang/Calendar/2026_2027%20Term-Dates.pdf'
	);
	expect(findLink(html, page, /Term-Dates/i, 2027)).toBe(
		'https://example.com/wp-content/uploads/2026/11/POWIIS_2027-2028-Term-Dates.pdf'
	);
	expect(findLink(html, page, /Term-Dates/i, 2028)).toBeUndefined();
	expect(findLink('<a href="/a/Term-Dates-2028-29.pdf?ver=2">', page, /Term-Dates/i, 2028)).toBe(
		'https://example.com/a/Term-Dates-2028-29.pdf?ver=2'
	);
});

test('tells days off from the events a calendar lists beside them', () => {
	const year = arrange(2026, [
		{ name: 'Staff return - start of Term 1', date: '2026-08-24' },
		{ name: 'Term 1 begins', date: '2026-08-26' },
		{ name: 'International Day', date: '2026-09-25' },
		{ name: 'No School / Professional Development for teachers', date: '2026-10-02' },
		{ name: 'Last day of Term 2', date: '2027-04-02' },
		{ name: 'Campus closed - Hari Raya Aidilfitri', date: '2027-03-10', endDate: '2027-03-12' }
	]);

	expect(year.terms).toEqual([{ name: 'Term 1', date: '2026-08-26' }]);
	expect(year.holidays).toEqual([
		{ name: 'No School / Professional Development for teachers', date: '2026-10-02' },
		{ name: 'Campus closed - Hari Raya Aidilfitri', date: '2027-03-10', endDate: '2027-03-12' }
	]);
});

test("dates a feed's event by the day it's on in Malaysia", () => {
	const feed = [
		'BEGIN:VEVENT',
		'DTSTART:20270103T233000Z',
		'DTEND:20270104T010000Z',
		'SUMMARY:Term 2 begins',
		'END:VEVENT'
	].join('\r\n');

	expect(events(feed, 2026)).toEqual([{ name: 'Term 2 begins', date: '2027-01-04' }]);
});

test('reads a break of Tenby that runs across two months', () => {
	const html = `Tenby International School Penang Calendar
		<table><tr><th>TERM 1</th><th>(26 August - 10 December 2026)</th></tr></table>
		<table><tr><th>TERM 2</th><th>(5 January - 9 April 2027)</th></tr>
		<tr><td>29/3 - 2/4/2027</td><td>Mid Term Break</td></tr></table>`;

	expect(tenby(html, 2026)).toContainEqual({
		name: 'Mid Term Break',
		date: '2027-03-29',
		endDate: '2027-04-02'
	});
});

test("puts an August at the end of a list in the year after the calendar's first", () => {
	const line = (y: number, text: string): Cell => ({ x: 0, y, text });
	const page = [
		line(40, 'Academic Calendar 2026/2027'),
		line(30, '26-Aug Start of Term 1'),
		line(20, '5-Jan Start of Term 2'),
		line(10, '23-Aug Start of Term 1')
	];

	expect(straits([page], 2026).map((entry) => entry.date)).toEqual([
		'2026-08-26',
		'2027-01-05',
		'2027-08-23'
	]);
});

test('keeps the commoner name for a day listed twice, whichever comes first', () => {
	const days = [
		{ name: 'Cuti Tambahan KPM', date: '2026-02-16' },
		{ name: 'Cuti Tambahan KPM', date: '2026-03-19' },
		{ name: '开斋节额外假期', date: '2026-03-20' },
		{ name: 'Cuti Tambahan KPM', date: '2026-03-20' }
	];
	const holidays = [
		{ name: 'Cuti Tambahan KPM', date: '2026-02-16' },
		{ name: 'Cuti Tambahan KPM', date: '2026-03-19', endDate: '2026-03-20' }
	];
	expect(yearly(2026, days).holidays).toEqual(holidays);
	expect(yearly(2026, days.toReversed()).holidays).toEqual(holidays);
});
