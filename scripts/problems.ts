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

const problems: string[] = [];

// An error nothing caught ends the run, and is reported the same way
process.on('uncaughtException', (error) => {
	report(
		`The run stopped: ${error instanceof Error ? error.message : error}. The run's log has the rest.`
	);
});
