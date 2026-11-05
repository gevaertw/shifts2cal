#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createCalendar } from './calendar.js';

function usage() {
  return 'Usage: npm start -- <input.json> [output.ics]';
}

async function main() {
  const [, , inputPath, outputPath] = process.argv;
  if (!inputPath || process.argv.length > 4) {
    throw new Error(usage());
  }

  const input = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  const calendar = createCalendar(input);
  const destination = resolve(outputPath ?? 'shifts.ics');
  await writeFile(destination, calendar, 'utf8');
  process.stdout.write(`Wrote ${destination}\n`);
}

main().catch((error) => {
  process.stderr.write(`Error: ${error.message}\n${usage()}\n`);
  process.exitCode = 1;
});
