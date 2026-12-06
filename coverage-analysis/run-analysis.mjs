import { readFileSync } from 'node:fs';
import { analyzeCoverage } from './analyze.mjs';

try {
  const [input, ...extra] = process.argv.slice(2);
  if (!input || extra.length) throw Error('Usage: node coverage-analysis/run-analysis.mjs input.json (or - for stdin)');
  const request = JSON.parse(readFileSync(input === '-' ? 0 : input, 'utf8'));
  console.log(JSON.stringify(analyzeCoverage(request), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
