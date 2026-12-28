import { appendFileSync } from 'node:fs';

/**
 * Something a run couldn't do, said with what to do about it. It's written to the file
 * PROBLEMS_FILE names, which the workflow posts to the repository as an issue, and shown as an
 * error on the run. The run still writes what it could, and fails at the end.
 */
export function report(problem: string) {
	problems.push(problem);
	console.log(`::error::${problem.replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
	if (process.env.PROBLEMS_FILE) appendFileSync(process.env.PROBLEMS_FILE, `- ${problem}\n`);
	process.exitCode = 1;
}

/**
 * Logs what answered a request that failed, to tell a firewall's refusal from the site's own
 * error. It's quoted onto one line, so nothing a site sends is read as a workflow command
 */
export async function logRefusal(response: Response) {
	const body = await response.text().catch(() => '');
	const start = body.replace(/\s+/g, ' ').trim().slice(0, 500);
	console.warn(
		`HTTP ${response.status} from ${response.url}, server: ${JSON.stringify(response.headers.get('server'))}, body: ${JSON.stringify(start)}`
	);
}

const problems: string[] = [];

// An error nothing caught ends the run, and is reported the same way
process.on('uncaughtException', (error) => {
	report(
		`The run stopped: ${error instanceof Error ? error.message : error}. The run's log has the rest.`
	);
});
