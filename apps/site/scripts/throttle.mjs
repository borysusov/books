// A slow connection in front of a server: a local one for `frames:check`'s cold Opening (#384), the live site for
// `vitals:check` (#493). A TCP forward from `port` to `host`:`target` that adds `rtt` ms of round trip and caps each
// direction's bandwidth, shared by every connection as a phone's radio or a home line is. It works for any browser, with no browser throttling API.
import { createServer, connect } from 'node:net';

/** When a chunk of `bytes` sent at `now` arrives, on a link that is busy until `link.free`; moves `link.free` on. */
export function arrival(link, now, bytes, rtt) {
  link.free = Math.max(now, link.free) + bytes / link.bytesPerMs;
  return link.free + rtt / 2;
}

/** A link of `mbps` megabits a second, idle. */
export const link = (mbps) => ({ free: 0, bytesPerMs: (mbps * 1e6) / 8 / 1000 });

/** Starts the forward; resolves to its server once it listens. */
export function throttle({ port, host = '127.0.0.1', target, rtt, down, up }) {
  const links = { down: link(down), up: link(up) };
  // each connection's chunks in a queue, written in order at their arrival times: one timer per chunk could fire out
  // of order, as Node rounds timer delays to whole ms
  const pipe = (from, to, l) => {
    const queue = [];
    let timer;
    let ended = false;
    const flush = () => {
      timer = undefined;
      while (queue.length && queue[0].at <= performance.now()) {
        const { chunk } = queue.shift();
        if (to.writable) to.write(chunk);
      }
      if (queue.length) timer = setTimeout(flush, Math.max(0, queue[0].at - performance.now()));
      else if (ended) to.end();
    };
    from.on('data', (chunk) => {
      const now = performance.now();
      queue.push({ at: Math.max(queue.at(-1)?.at ?? 0, arrival(l, now, chunk.length, rtt)), chunk });
      timer ??= setTimeout(flush, queue[0].at - now);
    });
    from.on('end', () => {
      ended = true;
      timer ??= setTimeout(flush, 0);
    });
    from.on('error', () => to.destroy());
  };
  const server = createServer((client) => {
    const upstream = connect(target, host, () => {
      pipe(client, upstream, links.up);
      pipe(upstream, client, links.down);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}
