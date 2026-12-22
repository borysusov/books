// A slow connection in front of a local server, for `frames:check`'s cold Opening (#384): a TCP forward from `port` to
// localhost:`target` that adds `rtt` ms of round trip and caps each direction's bandwidth, shared by every connection
// as a phone's radio or a home line is. It works for any browser, with no browser throttling API.
import { createServer, connect } from 'node:net';

/** When a chunk of `bytes` sent at `now` arrives, on a link that is busy until `link.free`; moves `link.free` on. */
export function arrival(link, now, bytes, rtt) {
  link.free = Math.max(now, link.free) + bytes / link.bytesPerMs;
  return link.free + rtt / 2;
}

/** A link of `mbps` megabits a second, idle. */
export const link = (mbps) => ({ free: 0, bytesPerMs: (mbps * 1e6) / 8 / 1000 });

/** Starts the forward; resolves to its server once it listens. */
export function throttle({ port, target, rtt, down, up }) {
  const links = { down: link(down), up: link(up) };
  // each chunk in order, at its arrival time, never ahead of the one before it on the same connection
  const pipe = (from, to, l) => {
    let last = 0;
    from.on('data', (chunk) => {
      const now = performance.now();
      last = Math.max(last, arrival(l, now, chunk.length, rtt));
      setTimeout(() => to.writable && to.write(chunk), last - now);
    });
    from.on('end', () => setTimeout(() => to.end(), Math.max(0, last - performance.now()) + 1));
    from.on('error', () => to.destroy());
  };
  const server = createServer((client) => {
    const upstream = connect(target, '127.0.0.1', () => {
      pipe(client, upstream, links.up);
      pipe(upstream, client, links.down);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}
