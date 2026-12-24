// The server build's catch-all (dev, e2e, Edit mode); the release build uses `page.release.tsx` (#365).
export { default, generateMetadata } from './catch-all';

// always not-found: nothing to validate, and validation reports the 404 itself as an error that blocks it (#197)
export const instant = false;
