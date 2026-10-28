import { useEffect, useState } from 'react';
import { Button } from './ui/button';
import {
  listProjects,
  listOutputs,
  openLocalProject,
  openOutput,
  removeLocalProject,
  type LocalProject,
  type LocalOutput,
} from '../lib/library';
import { download, formatTime, type Project } from '../lib/project';

export function LocalLibrary({
  project,
  onOpen,
  onBackup,
  backupDisabled,
}: {
  project: Project;
  onOpen: (file: File) => Promise<void>;
  onBackup: () => void;
  backupDisabled: boolean;
}) {
  const [projects, setProjects] = useState<LocalProject[]>([]),
    [outputs, setOutputs] = useState<LocalOutput[]>([]),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(false);
  async function refresh() {
    try {
      const [p, o] = await Promise.all([listProjects(), listOutputs()]);
      setProjects(p);
      setOutputs(o);
      setError('');
    } catch {
      setError(
        'On-device storage is unavailable. Open a project JSON file and keep manual backups.',
      );
    } finally {
      setLoaded(true);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function open(entry: LocalProject) {
    try {
      await onOpen(await openLocalProject(entry.file));
    } catch {
      setError('That local copy is unavailable. Open your JSON backup instead.');
    }
  }
  async function remove(entry: LocalProject) {
    if (
      !window.confirm(
        `Remove the on-device copy of “${entry.name}”? Original videos, downloaded backups and chosen exports stay on disk.`,
      )
    )
      return;
    try {
      await removeLocalProject(entry.file);
      await refresh();
    } catch {
      setError('Could not remove this local copy. Your open project and originals are unchanged.');
    }
  }
  async function output(entry: LocalOutput) {
    try {
      download(await openOutput(entry), entry.name.replace(/[\\/<>:"|?*]/g, '_'));
    } catch {
      setError('That cached export was cleared or evicted. Relink the source and export again.');
    }
  }
  return (
    <>
      <p className="muted small">
        Projects and retained exports are files on this device. Reopening a project still requires
        its original video. Browser storage can be evicted; downloaded JSON is your portable backup.
      </p>
      <Button size="small" onClick={onBackup} disabled={backupDisabled}>
        Download current JSON backup
      </Button>
      {backupDisabled && (
        <p className="subtle-warning">
          Apply pending lyrics and finish processing before downloading a backup.
        </p>
      )}
      {error && (
        <p role="alert" className="subtle-warning">
          {error}
        </p>
      )}
      <h3 className="library-heading">Projects on this device</h3>
      {!loaded && <p>Reading local files…</p>}
      {loaded && !projects.length && <p className="muted small">No saved local copies yet.</p>}
      <div className="local-library">
        {projects.map((entry) => (
          <article key={entry.file}>
            <div>
              <strong>{entry.name}</strong>
              <small>
                {formatTime(entry.duration)} · {entry.source}
              </small>
            </div>
            <Button
              size="small"
              aria-label={`Open local project ${entry.name}`}
              onClick={() => void open(entry)}
            >
              Open
            </Button>
            <Button
              size="small"
              disabled={entry.id === project.id}
              title={
                entry.id === project.id
                  ? 'Open another project before removing this local copy'
                  : undefined
              }
              aria-label={`Remove local project ${entry.name}`}
              onClick={() => void remove(entry)}
            >
              Remove local copy
            </Button>
          </article>
        ))}
      </div>
      <h3 className="library-heading">Retained exports</h3>
      {!outputs.length && loaded && (
        <p className="muted small">
          Finalized browser downloads appear here until export cache is cleared. Files saved to a
          chosen destination remain in that folder.
        </p>
      )}
      <div className="local-library">
        {outputs.map((entry) => (
          <article key={entry.file}>
            <div>
              <strong>{entry.name}</strong>
              <small>
                {entry.width} × {entry.height} · revision {entry.revision} ·{' '}
                {(entry.size / 1024 ** 2).toFixed(1)} MB
              </small>
            </div>
            <Button
              size="small"
              onClick={() => void output(entry)}
              aria-label={`Download retained export ${entry.name}`}
            >
              Download
            </Button>
          </article>
        ))}
      </div>
    </>
  );
}
