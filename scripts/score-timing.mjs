import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { scoreTiming } from './timing-score.ts';

const files = process.argv.slice(2);
if (files.length < 2 || files.length > 3) {
  process.stderr.write(
    'Usage: node scripts/score-timing.mjs REFERENCE.json DRAFT.json [CORRECTED.json]\n',
  );
  process.exitCode = 1;
} else {
  try {
    const bytes = await Promise.all(files.map((file) => readFile(file)));
    const report = scoreTiming(...bytes.map((data) => JSON.parse(data)));
    report.inputSha256 = bytes.map((data) => createHash('sha256').update(data).digest('hex'));
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } catch (error) {
    // Validation/IO errors must not echo private text, file paths or JSON payloads.
    process.stderr.write(
      error.name === 'ZodError'
        ? 'Invalid reference/project timing data.\n'
        : error.code || error.name === 'SyntaxError'
          ? 'Could not read valid local JSON inputs.\n'
          : error.message + '\n',
    );
    process.exitCode = 1;
  }
}
