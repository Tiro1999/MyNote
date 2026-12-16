# MyNotes Notebook

# Version Changelog

---

v0.3.2

- electron → v45.x (upgrade)
- vite → ^8.0.0 (critical RCE fix)
- electron-builder → ^26.18.0 (latest stable 26.x)
- electron-updater → 6.8.12 (latest 6.x)
- @vitejs/plugin-react → ^6 (required for vite 8 peer deps)
- electron-vite → ^6 (required for vite 8 peer deps)
- tsconfig.node.json: "moduleResolution": "bundler" add
- tsconfig.web.json: "moduleResolution": "bundler" add
- vitest.config.ts: esbuild.jsx replaced with @vitejs/plugin-react 
- package.json: devEngines removed
- engines.npm: >=11.0.0 → >=12.0.0
- pin-npm/action.yml: Fallback to engines.npm 

---

v0.3.1

- Adjust CI release draft filenames 
- Auto Update fix

---

v0.3.0

- Add Headline links
- Add Web Hyperlink
- Security Patches
- Vulnerability scanner split release and dev

---

v0.2.0

- fix dependency vulnerabilities of packages
- structural refactoring for optimized architecture

---

v0.1.12

- fix dependency vulnerabilities of packages

---

v0.1.11

- fix dependency vulnerabilities of packages

---

v0.1.10

- fix dependency vulnerabilities of packages

---

v0.1.9

- ci-fix dependency SBOM generation oxide-wasm32-wasi in lockfile

---

v0.1.8

- fix dependency vulnerabilities of packages
- migrate to tailwind v4
- override @electron/get to v5
- security patch

---

v0.1.7

- fix dependency vulnerabilities of packages
- security patch

---

v0.1.6

- fix dependency vulnerabilities of packages

---

v0.1.5

- fix dependency vulnerabilities of packages
- fix dependency vulnerabilities of packages with breaking changes and migration

---

v0.1.4

- fix dependency vulnerabilities of packages

---

v0.1.3

- fix dependency vulnerabilities of packages

---

v0.1.2

- fix dependency vulnerabilities of packages

---

v0.1.1

- date: 09.07.2026
- [Release](https://github.com/Tiro1999/MyNote/releases#release-untagged-fbf845e7daa348e86ef8)
- add finance planning tools by backslash command template
- add finance statistics on backslash command
- add table interactive user adjustments
- add table finance ledger template with ledger id for reference in statistics
- add financial import/export data functionality
- add [Money Manager App](https://www.realbyteapps.com/)
- fixed render issues/freezes on larger data imports from Money Manager Data

---

v0.1.0

- date: 04.07.2026
- first draft version of MyNotes Notebook.
- Templates for table, colored text fields, content and site views are included.
- Hyperlinks are supported in the content view.
- SBOM tracking is included for all dependencies.

---
