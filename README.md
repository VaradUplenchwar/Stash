# drishya — Second Brain

drishya is a local-first Chrome extension for saving webpages, selected text, and personal notes. It uses Manifest V3 and vanilla JavaScript; all vault data stays in `chrome.storage.local` and is never sent to a server.

## Install in Chrome

1. Download or clone this project and keep its directory on your computer.
2. Open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select the project folder containing `manifest.json`.
5. Pin drishya from Chrome's Extensions menu for quick access.

The extension requires Chrome/Chromium with Manifest V3 support. Reload it from `chrome://extensions` after changing local files.

## Use

- Click the extension icon on a webpage to save that page, add notes/tags, and mark it as a favorite.
- Select text on an HTTP(S) webpage, right-click, and choose **Save selection to drishya**.
- Open **Dashboard** in the popup to search, filter, edit, favorite, or delete saved resources.
- Use **New Note / Link** in the dashboard for notes without a source webpage.
- Open **Settings** to export or import a JSON backup, manage delete confirmation, or clear the local vault.

Repeated saves of the same normalized URL and same selected text are detected. A page and individual highlights from that page are separate resources.

## Architecture

- `manifest.json` declares the MV3 popup, module service worker, icons, and least-required Chrome permissions. The popup injects the selection reader only into the active page after a user click, using `activeTab` and `scripting`.
- `popup/` provides the compact page/highlight capture and quick-note interface.
- `background/service-worker.js` creates the selection context menu and stores selections from HTTP(S) pages.
- `scripts/content.js` responds to the popup's request for the active page's current selection; it is injected on demand rather than running on every webpage.
- `dashboard/` provides the full library UI, filtering, search, resource editing, settings, and JSON backup tools.
- `utils/helpers.js` contains pure normalization, formatting, and URL/tag helpers.
- `utils/storage.js` centralizes local storage operations, duplicate detection, and resource/tag/settings CRUD.
- `assets/icons/` contains the extension icons.

## Data and privacy

Resources, tags, and preferences are persisted in `chrome.storage.local`. No account, external service, analytics, remote code, or backend is used. Backups are plain JSON files; store exported backups somewhere private if they contain sensitive notes.

Resource fields: `id`, `title`, `url`, `domain`, `selectedText`, `notes`, `tags`, `favorite`, `createdAt`, and `updatedAt`.

## Manual testing checklist

- [ ] Load unpacked without manifest or missing-file errors.
- [ ] On an HTTP(S) webpage, verify the popup shows the page title and URL and saves the page.
- [ ] Save the same page twice and verify duplicate feedback; save a selected highlight and verify it is stored separately.
- [ ] Select text and use the right-click context-menu item; verify the saved resource includes source title, URL, and selection.
- [ ] On a restricted Chrome page, verify page capture is disabled while a standalone quick note can still be saved.
- [ ] Create/edit a note or link in the dashboard; verify notes, tags, favorite state, and edits persist after closing/reopening it.
- [ ] Verify search finds title, URL, highlight, note, and tag text; test tag filters, Favorites, Recently Added, and each sort option.
- [ ] Delete a resource and a tag; verify confirmation behavior and that deleting a tag removes it from associated resources.
- [ ] Export a backup, import it, and verify duplicate entries are skipped; try malformed JSON and a file larger than 5 MB.
- [ ] Change settings, clear all data, and verify the vault resets to default tags and preferences.
- [ ] In DevTools, verify stored text is rendered as text and unsafe URL schemes are not opened as links.
