import type { FromWorker, ToWorker } from '../types.ts';
import { ingest } from './pipeline.ts';

const jobs = new Map<string, { abort: AbortController; go: () => void }>();
const emit = (m: FromWorker) => self.postMessage(m);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'go') return jobs.get(m.job)?.go();
  if (m.type === 'cancel') { jobs.get(m.job)?.abort.abort(); jobs.get(m.job)?.go(); jobs.delete(m.job); return; }
  const abort = new AbortController();
  let go = () => {};
  const ready = new Promise<void>((r) => (go = r));
  jobs.set(m.job, { abort, go });
  ingest(m.job, m.name, m.buf, m.engine, emit, () => ready, abort.signal)
    .catch((err) => { if (!abort.signal.aborted) emit({ type: 'error', job: m.job, message: err instanceof Error ? err.message : 'This file could not be read.' }); })
    .finally(() => jobs.delete(m.job));
};
