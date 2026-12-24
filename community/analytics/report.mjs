// Build a single offline page. The generated report contains no events or credentials.
import { readFileSync } from 'node:fs';
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
process.stdout.write(
  read('report.html')
    .replace('<!-- logo -->', () => read('../public/logo.svg'))
    .replace('// include cohorts.mjs', () => read('cohorts.mjs')),
);
