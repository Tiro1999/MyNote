# Navigation

This page describes the `navigation` module: the text forms of internal links, how a jump finds its target and arrives there, the back history and the keys that go back.

![Jump and back: link click, jumpTo and findTarget, history, arrival, select, canvas reveal; back keys](jump-and-back.drawio.svg)

An internal link is a hyperlink to a heading or to a text box of the notebook folder. A click stays in the app: the target page opens, the text box comes into view and the heading, or the frame of the text box, is highlighted for 1.5 seconds. Back navigation returns to the page and the view from before the jump.

Code: [`application/src/renderer/src/navigation`](../../../../application/src/renderer/src/navigation). Other modules use only the barrel `index.ts`.

## Module map

| File | Role |
|---|---|
| `internalLink.ts` | `parseInternalLink`, `formatInternalLink`: the only way between link text and a `JumpTarget` |
| `model.ts` | the type `JumpTarget` |
| `find.ts` | `findTarget`, `headingIdsIn`, `pageHeadingIds`, `headingIdCount`: the search, on plain page data |
| `store.ts` | `useNavigationStore` (jump, back, history, arrival, copied link), `registerCanvas`, `openPageHeadingCount`, `openPageHeadingIds`, `startArrivalSync` |
| `backKeys.ts` | `startBackNavigation`, `isBackGesture` |

`navigation` imports only `notebook`, `storage` and `ui` (`MODULES` in [`application/eslint.config.js`](../../../../application/eslint.config.js)); it never imports `canvas` or `editor`, which is why it has its own `View` type with the shape of the canvas `Viewport`. `editor` (click, copy, menu, heading ids) and `canvas` (registration, arrival) import it; `main.tsx` starts `startArrivalSync` and `startBackNavigation`.

## Link text forms

| Link | Text | Rules |
|---|---|---|
| Heading link | `mynote://heading/<headingId>?page=<kind>:<contentId>&box=<textBoxId>` | `&box=…` is left out when the text box id is not valid |
| Text box link | `mynote://box/<textBoxId>?page=<kind>:<contentId>` | `<textBoxId>` is the existing id of the text box element |

- `kind` is `section` (chapter note) or `page`. Every id must match `isValidId`, so an id that becomes a path segment is safe.
- `parseInternalLink` matches one anchored pattern per kind, in this parameter order, and checks each id. Anything else (another order, an extra parameter, an id outside the pattern, another scheme) gives `null`, so it is no internal link.
- The text forms are persisted in the `href` of the `link` mark and never change once released ([file format](../../file-format/file-format.md#links-and-heading-ids)). A link names ids only, never a position.

## Jump

1. A click reaches `useLinkStore.requestOpen(href)` through `linkGuard`; "Open link" in the text box menu takes the same way. `requestOpen` asks `parseInternalLink` first. A target goes to `jumpTo`; no dialog, no `window.open` ([links](../editor/links.drawio.svg)).
2. `jumpTo` reads the place it leaves (page and view) from the registered canvas and the current selection, then runs `findTarget`. A heading is searched in the stored text box, then in the other text boxes of the stored page, then on every other page in sidebar order (`contentRefs`); the first match wins. A text box is searched on its stored page only.
3. The open page is read from its canvas, so edits not saved yet count; every other page comes from its `page.json`. A page that cannot be read is skipped.
4. **Not found.** The toast "Heading not found." or "Text box not found.". History, arrival and selection stay as they were, and the link is not rewritten: the next click searches again.
5. **Found.** The place goes onto the history (up to `HISTORY_LIMIT` = 50), the arrival `reveal` is set and `select(page)` opens the page. A jump overtaken meanwhile by a later jump, by a step back or by another selection is dropped, with no toast.
6. **Arrival.** `CanvasView` waits until its page is open, loaded and measured, centres on the text box (a heading link into a box taller than the view shows the box top), and the box reveals the heading (scroll inside the box, `heading-flash` for `REVEAL_MS`) or frames itself in amber for a text box link. Details: [canvas](../canvas/canvas.md#link-targets-registration-and-arrival).

`startArrivalSync` drops a pending arrival when the selection moves to another page or to none, and a page that fails to load settles it without acting, so an arrival never fires later by surprise.

## Back

| Where | Gesture |
|---|---|
| Windows, Linux | Alt+← |
| macOS | ⌘[ (Option+← moves the caret by a word there) |
| every platform | the mouse back button (button 3) |

- `startBackNavigation` listens to `keydown` and `mouseup` on `window`, calls `preventDefault` and then `back()`. A key repeat, or a key press with Ctrl or Shift, does nothing. `Modal` stops both events, so the gesture does nothing while a dialog is open.
- `back()` takes the last place whose page still resolves in the notebook tree, drops it and every later place that no longer resolves, sets the arrival `restore` and selects the page. The canvas of a page starts at the default view and then shows the stored one (`show(view)`). With no such place left, `back()` only clears the history. It also drops a jump that is still searching.
- One step per press. A jump within the same page counts too. The history lives for the session only.

## Copied link

"Copy heading link" and "Copy text box link" store `{ link, text }` in the store (`remember`) after the clipboard write succeeded. The hyperlink menu reads it when it opens on a place that is not a link, and `takeCopied` clears it once the link was inserted. It is kept in memory: the clipboard is never read, because the session denies every permission ([IPC](../../main/ipc.md)).

## Known limits

- No forward navigation, no list of past jumps, no history after a restart.
- A link is not rewritten when its heading was found on another page.
- While the open page is still loading, a jump sees it without text boxes.
- A link to a local file or folder is not supported.
- A heading dragged into another text box of the same page loses its id, so a link to it no longer finds it (cut and paste keeps the id); changing the level of several headings at once drops their ids.

Debug logs use `createLogger('navigation')` and appear in dev and experimental builds. Names: [glossary](../../../glossar.md) section Navigation.
