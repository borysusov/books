# A Book's Title stays in its Book language

Everything the site writes follows the Site language, but a Book is a printed object with one name. The Title shown on the Shelf and the Cover is always the printed one, in the Book language; the Book screen adds an optional Translated title for the Site language and says which language the Book is in. So the data holds one printed Title plus a per-language translation, not a title per Site language. Description, alt text and the End card still follow the Site language.

## Considered Options

- **Translate the Title per Site language**: rejected; the name on the Shelf would not match the Cover, and a visitor would search for a book that does not exist under that name.
- **Printed Title only, no translation**: rejected; a visitor who cannot read Cyrillic gets no idea what the Book is called.
