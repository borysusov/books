# Books

A presentation site for three illustrated children's books, with a page-turn viewer that feels like Apple Books.

## Language

**Book**:
One of the illustrated children's books presented on the site, each published in a single Book language.
_Avoid_: title, album, publication

**Book language**:
The language a Book is printed in (Belarusian or Russian); it never changes with the Site language.
_Avoid_: edition language, locale

**Site language**:
The language of the site's own text: Russian, Belarusian, Polish or English, chosen by the visitor.
_Avoid_: locale, UI language

### The book

**Cover**:
The front of a Book; it is the first Page and does not count toward the Preview length.
_Avoid_: title page, front page

**Page**:
One side of a Sheet, carrying one illustration or text from a Book.
_Avoid_: face, side, leaf

**Sheet**:
A leaf of paper that turns as a unit, with a Page on each side.
_Avoid_: leaf, page

**Spread**:
Two facing Pages seen together, as in an open printed book.
_Avoid_: double page, two-page view

**Page size**:
The width and height of a Book's Pages as printed; Books differ in it, and the site draws each Book in its own.
_Avoid_: format, aspect, trim

**Crop**:
The part of a Page that a phone held upright shows, chosen once for each Page so that all its words are inside; a wide Page may have two, shown one after the other.
_Avoid_: frame (the Board), zoom, slice

**Skipped Page**:
A Page that a phone leaves out because every Crop of it is marked so, except on its side beside a Page it shows; a desktop shows it, and it stays in the store.
_Avoid_: hidden, deleted, removed Page

**Column**:
Where the words of a Crop lie across the Page; a phone starts every one at the same distance from its left edge.
_Avoid_: text box, margin

**Strip**:
One calm colour from a Page's edge, fading into its picture, which fills what of a phone's screen the Page does not reach.
_Avoid_: surround, background, margin, bleed

**Back cover**:
The back of a Book, printed on its last Page. It is not part of the Preview, but it is public: a Visitor who Turns past the End card sees the Book closed on it.
_Avoid_: rear cover, back page

**Board**:
The hard cover of a Book as the site draws it: it shows as a thin edge around every Page and the End card; the Cover is its front, and the Back cover its back. Left of the spine it has the Cover's colour, right of it the Back cover's.
_Avoid_: frame, border

**Spine band**:
The strip of a Cover along the spine in its own colour, as the cloth of a printed hardcover; the Board shows it too, either side of the spine.
_Avoid_: spine cloth, stripe

**Joint**:
The soft dent along a Cover beside the spine, where a hard cover hinges.
_Avoid_: groove, hinge, gutter

**Print PDF**:
The file a Book was printed from; every Page and Illustration of the Book is taken from it.
_Avoid_: source file, master, InDesign file

**Illustration**:
An image from a Book on its own, without the text set over it on the Page.
_Avoid_: graphic, artwork, picture

**Original**:
The full-resolution, private copy of a Page or Illustration; only web copies of the Cover, the Preview, the Pastedown and the Back cover are ever public.
_Avoid_: master, source, full-res

**Web copy**:
A resized, public image of a Cover, a Preview Page, a Pastedown or a Back cover, made from its Original and safe for any Visitor to load.
_Avoid_: thumbnail, derivative, asset

**Paper tint**:
A faint paper colour the site lays over a whole Book (its Cover and Pages) so a mostly white Book stands off the site's background; the Originals keep their own colours.
_Avoid_: filter, overlay, background

**Title**:
A Book's name as printed on its Cover, always in the Book language.
_Avoid_: name, heading

**Translated title**:
An optional rendering of a Book's Title in a Site language, shown beside the Title, never instead of it.
_Avoid_: localised title, subtitle

**Turn**:
Moving one Sheet from one side of the book to the other.
_Avoid_: flip, page flip, swipe

### The site

**Screen**:
One route of the site as a visitor sees it, e.g. the home screen or a Book's screen.
_Avoid_: page (reserved for Book pages), view

**Shelf**:
The row of Book thumbnails on the home screen, used to jump to a Book.
_Avoid_: carousel, gallery, book list

**Opening**:
The animation that grows a Cover from the Shelf into the closed Book on its Book screen. On a phone the Cover swings open on its spine, and the first Page inside grows over the whole screen.
_Avoid_: intro, zoom

**Switch**:
Moving from one Book to the next or previous one on the Book screen, in Shelf order; after the last Book comes the first.
_Avoid_: flip, swipe, scroll

**Position memory**:
The Page each Book reopens on when the Visitor Switches away and back, kept in memory for the tab only; a fresh visit to a Book starts at the Cover, and opening a Book from the Shelf always starts again with the Opening.
_Avoid_: bookmark, saved position, resume

**Book info**:
A Book's printed Title, Translated title, Book language and description, shown in a box in the middle of the Screen, over a veil in the site's colour, when ⓘ is pressed on the Book screen or beside a Book on the Shelf. It isn't a Screen of its own.
_Avoid_: sheet (a Sheet is a leaf of the Book), modal, About

**Widget**:
One of the pieces of the home screen in its fixed place: the site title, the intro text, the Shelf, the Podcasts link and the © line. An Owner edits a Widget's text in Edit mode, not its place.
_Avoid_: block, component, control

**Edit mode**:
The state of the site for a signed-in Owner: the home and Book screens rendered from the Draft, where text is edited in place.
_Avoid_: admin, CMS, dashboard

**Draft**:
The version of the site's text that Edit mode saves to; Visitors never see it until it is Published.
_Avoid_: staging, unsaved changes

**Publish**:
Making the Draft what Visitors see; it replaces the published version as a whole.
_Avoid_: deploy, release (that is a **Release**), save

**Release**:
A version of the public site, built on the Owner's Mac from the seeded content and put online; Visitors get it as a whole. Not Publish, which makes the Draft live from Edit mode.
_Avoid_: deploy, publish, version

**Owner**:
A person allowed to sign in and use Edit mode; Visitors never sign in.
_Avoid_: admin, user, editor

**Allow-list**:
The Google accounts of the Owners; only these can sign in.
_Avoid_: whitelist, admin list

**Visitor**:
Anyone using the site who is not signed in as an Owner; a Visitor never signs in and has no account.
_Avoid_: user, guest, customer

### Access

**Preview**:
The opening pages of a Book that any visitor can turn through; the pages after it are never published.
_Avoid_: sample, demo, free pages

**End card**:
What a Visitor reaches after the last Preview Page: a short note on how the Books were made and an invitation to get in touch now, and to buy later. It is not a Page: it is the inside of the printed Book's hard cover, its Pastedown, with the Back cover on its other side.
_Avoid_: paywall, outro, end screen

**Pastedown**:
The page glued to the inside of a printed Book's back cover: the last Spread's right half in its Print PDF, art without text. It is the End card's background, and public as the Cover and the Preview are.
_Avoid_: endpaper, back page, last page
