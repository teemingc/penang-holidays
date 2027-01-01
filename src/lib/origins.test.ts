import { expect, test } from 'vitest';
import { originOf } from './origins.ts';

test('links a second or replacement day to the holiday it is for', () => {
	const article = 'https://en.wikipedia.org/wiki/Chinese_New_Year';
	expect(originOf('Tahun Baru Cina', 'en')).toBe(article);
	expect(originOf('Tahun Baru Cina (Hari Kedua)', 'en')).toBe(article);
	expect(originOf('Cuti Ganti Tahun Baru Cina', 'en')).toBe(article);
	expect(originOf('Cuti Ganti Tahun Baru Cina', 'ms')).toBe(
		'https://ms.wikipedia.org/wiki/Tahun_Baru_Cina'
	);
});

test('leaves a holiday without one article of its own unlinked', () => {
	expect(
		originOf('Hari Jadi Tuan Yang Terutama Yang di-Pertua Negeri Pulau Pinang', 'en')
	).toBeUndefined();
	expect(originOf('Cuti Ganti Hari Wesak dan Hari Malaysia', 'en')).toBeUndefined();
	expect(originOf('Hari Baharu', 'en')).toBeUndefined();
});
