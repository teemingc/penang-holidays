import { logRefusal } from './problems.ts';

// The Penang portal returns HTTP 500 to clients without a browser user agent
const USER_AGENT =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

// The portal is slow and drops connections now and then, so retry a few times
export async function fetchSource(url: string, attempts = 4): Promise<Response> {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { 'user-agent': USER_AGENT },
				signal: AbortSignal.timeout(180_000)
			});

			if (!response.ok) {
				await logRefusal(response);
				throw new Error(`${url} responded with HTTP ${response.status}`);
			}

			return response;
		} catch (error) {
			if (attempt >= attempts) throw error;

			console.warn(`Attempt ${attempt} failed (${error}), retrying in ${attempt * 10}s`);
			await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
		}
	}
}
