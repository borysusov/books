// Dev-only listing of public/pages and public/reference (served by the middleware in vite.config.ts).
export async function listFiles(dir: 'pages' | 'reference'): Promise<string[]> {
  try {
    const r = await fetch(`/__files?dir=${dir}`);
    return r.ok ? ((await r.json()) as string[]) : [];
  } catch {
    return [];
  }
}

export const isImage = (u: string) => /\.(svg|png|jpe?g|webp|avif|gif)$/i.test(u);
export const isVideo = (u: string) => /\.(mp4|mov|m4v|webm)$/i.test(u);
