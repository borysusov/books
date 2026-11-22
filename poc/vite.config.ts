import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

// Dev-only listing of public/pages and public/reference, so dropped-in files show up without a manifest.
export default defineConfig({
  server: { host: true },
  plugins: [
    {
      name: 'poc-list-files',
      configureServer(server) {
        server.middlewares.use('/__files', (req, res) => {
          const dir = new URL(req.url ?? '', 'http://x').searchParams.get('dir');
          if (dir !== 'pages' && dir !== 'reference') {
            res.statusCode = 400;
            res.end();
            return;
          }
          let files: string[] = [];
          try {
            files = readdirSync(join(server.config.publicDir, dir)).filter((f) => !f.startsWith('.'));
          } catch {
            /* folder missing: empty list */
          }
          files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(files.map((f) => `/${dir}/${encodeURIComponent(f)}`)));
        });
      },
    },
  ],
});
