# Edit mode edits text only; the seed owns images

An Owner needs to fix a description or a Title from the browser, nothing more; three Books change rarely. So Edit mode edits text only (site title, intro text, and each Book's Title, Translated titles and description), in place on the real Screens. Everything that needs an image (a new Book, Pages, page order, the Preview count) and the Book settings (published or draft, layout, Book language, Shelf order) come from the local Print PDF import and seed. Edit mode therefore has no uploads, and no image processing runs on Railway.

Because both now write the same documents, the rule is: the store owns the text, the seed owns the images. For a Book already in the store the seed keeps the store's text and replaces only images and settings, in both `draft.json` and `published.json`; `book.json` text is used only for a new Book. A seed that rebuilds the documents from `book.json` would silently overwrite an Owner's edits.

## Considered Options

- **Uploads and server-side import in Edit mode**: rejected; it means Poppler and large uploads on Railway for a change that happens once per Book.
- **A free layout grid for the home screen's Widgets**: rejected for now; three pieces are placed once. A drag-and-snap grid stays a possible later ticket if an Owner asks.
- **Owner text in its own documents, separate from the seed's**: rejected; more files and reads for what a merge by slug does.
