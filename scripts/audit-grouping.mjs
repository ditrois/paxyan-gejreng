import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

// Developer audit only. Inputs stay local; neither corpus text nor filesystem
// paths are included in the report. Reference kinds can come from source markup.
const [manifest, output] = process.argv.slice(2);
if (!manifest || !output) {
  process.stderr.write('Usage: node scripts/audit-grouping.mjs CORPUS.json REPORT.json\n');
  process.exitCode = 1;
} else {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { parseTextSubtitles } = await server.ssrLoadModule('/src/lib/lyrics.ts');
    const { newProject, projectSchema } = await server.ssrLoadModule('/src/lib/project.ts');
    const { joinCueTimings } = await server.ssrLoadModule('/src/lib/timing.ts');
    const { plainProject } = await server.ssrLoadModule('/src/lib/plain-project.ts');
    const corpus = JSON.parse(await readFile(manifest, 'utf8'));
    const results = [];
    for (const entry of corpus) {
      const raw = await readFile(entry.textFile, 'utf8');
      const sourceRows = raw.split(/\r\n|\r|\n/).filter((row) => row.trim());
      const refs = entry.rowsAnnotated.filter((row) => row.kind !== 'blank');
      const errors = [],
        owners = [],
        oversizedRuns = [];
      const fail = (type, rows) => errors.push({ type, rows });
      const parsed = parseTextSubtitles(raw, 300);
      if (parsed.sourceText !== raw) fail('source_changed', []);
      if (
        JSON.stringify(parsed.cues.flatMap((c) => c.text.split('\n'))) !==
        JSON.stringify(sourceRows)
      )
        fail('row_stream_changed', []);
      if (JSON.stringify(refs.map((r) => r.text)) !== JSON.stringify(sourceRows))
        throw Error('Reference rows do not match source');
      let cursor = 0;
      for (const [i, cue] of parsed.cues.entries()) {
        const rows = cue.text.split('\n');
        if (!cue.textBlock || cue.chords.length || rows.length > 4) fail('invalid_component', []);
        const kinds = refs.slice(cursor, cursor + rows.length);
        if (kinds.some((r) => r.kind === 'lyric')) {
          if (kinds.some((r) => r.kind === 'heading'))
            fail(
              'heading_mixed_with_lyrics',
              kinds.map((r) => r.row),
            );
          if (kinds.some((r) => r.kind === 'note'))
            fail(
              'note_mixed_with_lyrics',
              kinds.map((r) => r.row),
            );
        }
        for (const _row of rows) owners[cursor++] = i;
      }
      for (let i = 0; i < refs.length; i++) {
        if (refs[i].kind !== 'chord' || refs[i + 1]?.kind !== 'lyric') continue;
        let end = i + 1;
        while (refs[end + 1]?.kind === 'lyric') end++;
        if (owners[i] !== owners[i + 1]) fail('pair_split', [refs[i].row, refs[i + 1].row]);
        if (end - i < 4) {
          if (owners[i] !== owners[end]) fail('wrapped_run_split', [refs[i].row, refs[end].row]);
        } else oversizedRuns.push({ firstRow: refs[i].row, rows: end - i + 1 });
      }
      const project = newProject();
      project.lyrics = raw;
      project.source = {
        name: 'audit',
        size: 1,
        lastModified: 0,
        fingerprint: 'audit',
        duration: 300,
        width: 1280,
        height: 720,
        rotation: 0,
      };
      project.clips = [{ id: 'audit-clip', start: 0, end: 300 }];
      project.cues = joinCueTimings(parsed.cues, 300);
      const roundTrip = projectSchema.parse(JSON.parse(JSON.stringify(project)));
      if (JSON.stringify(plainProject(roundTrip)) !== JSON.stringify(roundTrip))
        fail('non_idempotent_reopen', []);
      if (
        project.cues[0]?.start !== 0 ||
        project.cues.at(-1)?.end !== 300 ||
        project.cues.some((c, i) => c.end <= c.start || (i && c.start !== project.cues[i - 1].end))
      )
        fail('timing_gap_or_overlap', []);
      results.push({
        artist: entry.artist,
        title: entry.title,
        url: entry.url,
        sha256: createHash('sha256').update(raw).digest('hex'),
        characters: raw.length,
        sourceRows: raw.split(/\r\n|\r|\n/).length - Number(raw.endsWith('\n')),
        nonblankRows: sourceRows.length,
        blocks: parsed.cues.length,
        errors,
        oversizedRuns,
        status: errors.length ? 'fail' : 'pass',
      });
    }
    await writeFile(
      output,
      JSON.stringify(
        {
          songs: results.length,
          passed: results.filter((r) => r.status === 'pass').length,
          results,
        },
        null,
        2,
      ) + '\n',
    );
    const failed = results.filter((r) => r.status === 'fail');
    process.stdout.write(
      JSON.stringify({
        songs: results.length,
        passed: results.length - failed.length,
        failed: failed.map((r) => ({ title: r.title, errors: r.errors })),
        oversizedRuns: results.flatMap((r) => r.oversizedRuns).length,
      }) + '\n',
    );
    if (failed.length) process.exitCode = 1;
  } catch {
    process.stderr.write(
      'Could not complete the local grouping audit; check manifest and reference rows.\n',
    );
    process.exitCode = 1;
  } finally {
    await server.close();
  }
}
