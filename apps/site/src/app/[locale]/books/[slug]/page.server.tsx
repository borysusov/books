// The Book screen in the server build (dev, e2e, Edit mode): Cache Components' route segment config. The release
// build has no Cache Components (static export refuses them, #365) and uses `page.release.tsx`.
export { default, generateMetadata, generateStaticParams } from './book-page';

// fully static: an unknown slug is a real 404, not a 200 shell around the not-found screen
export const ensureStatic = 'navigation';
// the screen needs its slug (start, not-found), and that is URL data, which instant-navigation validation wants
// under a Suspense. It does not hold a navigation back: the route is fully static and each Shelf link prefetches
// its Book in full (`<Link prefetch>`), so a click waits for no request (measured in #197). Moving the slug behind a
// Suspense made the click 300 ms slower (React's Suspense reveal throttle), so the route opts out of that check.
export const instant = false;
