import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

/** globalSetup of `e2e:stress` (after the web server is up): one busy thread per core, like a loaded CI runner. */
export default function stressLoad() {
  const burners = Array.from({ length: availableParallelism() }, () => new Worker('for (;;);', { eval: true }));
  return () => Promise.all(burners.map((w) => w.terminate()));
}
