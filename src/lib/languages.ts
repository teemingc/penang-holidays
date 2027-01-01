// malay as the portal publishes it, plus english and chinese translations

export const LANGUAGES = ['ms', 'en', 'zh'] as const;
export type Language = (typeof LANGUAGES)[number];

/** tags for lang and Content-Language, chinese is simplified as written in malaysia */
export const TAGS: Record<Language, string> = { ms: 'ms', en: 'en', zh: 'zh-Hans-MY' };

/** How long from `today` till `date`, both as 2026-02-17: today, tomorrow, in 20 days */
export const until = (date: string, today: string, tag: string) =>
	new Intl.RelativeTimeFormat(tag, { numeric: 'auto' }).format(
		Math.round((Date.parse(date) - Date.parse(today)) / 864e5),
		'day'
	);

export const isLanguage = (value: string): value is Language =>
	LANGUAGES.includes(value as Language);
