# UI components come from shadcn/ui, owned in `packages/ui`

The public site needs only a few controls (the language switcher, the ⓘ sheet, Turn buttons), but Edit mode needs many: menus, dialogs, toolbars, popovers, tooltips. Every one of them must be keyboard- and screen-reader-correct and look Apple-like, not like a component library's default. So all UI building blocks come from shadcn/ui: its CLI copies each component's source into `packages/ui`, where we own and restyle it, while the hard behaviour (focus, keyboard, Esc and outside click, ARIA) comes from the primitives library it builds on. Features import components only from `@books/ui`; nothing hand-rolls a dropdown, dialog or sheet.

## Considered Options

- **Hand-built components per feature**: rejected; every agent re-solves focus and keyboard handling, and the first one (a `<select>` switcher) already broke WCAG 3.2.2.
- **A packaged component library (MUI, Chakra, Mantine)**: rejected; its look fights the Apple-like design, and restyling a dependency is harder than editing our own copy.
- **Headless primitives only (Radix or Base UI directly)**: rejected; correct behaviour, but every component's markup and styling would still be written from scratch. shadcn gives that starting point on top of the same primitives.
