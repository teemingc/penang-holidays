// Where each public holiday comes from, on Wikipedia in the page's languages. Keyed by its
// English name in names.ts, which is the same however the portal spells it that year
import type { Locale } from './paraglide/runtime.js';
import { translate } from './names.js';

const articles: Record<string, Record<Locale, string>> = {
	"New Year's Day": { en: "New_Year's_Day", ms: 'Hari_Tahun_Baharu' },
	'Chinese New Year': { en: 'Chinese_New_Year', ms: 'Tahun_Baru_Cina' },
	Thaipusam: { en: 'Thaipusam', ms: 'Thaipusam' },
	'Nuzul Al-Quran Day': { en: "Muhammad's_first_revelation", ms: 'Nuzul_Quran' },
	'Eid al-Fitr': { en: 'Eid_al-Fitr', ms: 'Hari_Raya_Aidilfitri' },
	'Labor Day': { en: 'Labour_Day#Origin', ms: 'Hari_Pekerja' },
	'Eid al-Adha': { en: 'Eid_al-Adha#Origin', ms: 'Hari_Raya_Aidiladha' },
	'Vesak Day': { en: 'Vesak', ms: 'Hari_Wesak' },
	'Birthday of HM Yang di-Pertuan Agong': {
		en: 'King_of_Malaysia#Official_birthday',
		ms: 'Yang_di-Pertuan_Agong#Hari_Keputeraan_Rasmi'
	},
	'Islamic New Year': { en: 'Islamic_New_Year', ms: 'Awal_Muharam' },
	'George Town Heritage Day': {
		en: 'Historic_Cities_of_the_Straits_of_Malacca',
		ms: 'George_Town,_Pulau_Pinang#Zon_Warisan_Dunia'
	},
	'National Day': { en: 'Independence_Day_(Malaysia)', ms: 'Hari_Kebangsaan_Malaysia' },
	"Prophet Muhammad's Birthday": { en: 'Mawlid', ms: 'Maulidur_Rasul' },
	'Malaysia Day': { en: 'Malaysia_Day', ms: 'Hari_Malaysia' },
	Diwali: { en: 'Diwali', ms: 'Deepavali' },
	'Christmas Day': { en: 'Christmas', ms: 'Krismas' }
};

/** The article on a portal name's holiday, or undefined if there is no good one */
export function originOf(name: string, locale: Locale): string | undefined {
	// a second or replacement day is explained by the holiday it's for
	const holiday = translate(name, 'en')?.replace(/ \((?:Second Day|observed)\)$/, '');
	const article = holiday && articles[holiday]?.[locale];
	return article && `https://${locale}.wikipedia.org/wiki/${article}`;
}
