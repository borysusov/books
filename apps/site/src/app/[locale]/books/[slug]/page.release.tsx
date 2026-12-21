// The Book screen in the release build (#365): plain static export, so none of `page.server.tsx`'s Cache Components
// route segment config; an unknown slug has no file, so the host serves the not-found screen.
export { default, generateMetadata, generateStaticParams } from './book-page';
