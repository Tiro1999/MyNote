# Software Bill of Materials (SBOM)

How MyNote produces, checks and scans its SBOM: one CycloneDX file per release, a CI check that keeps the generation working, and a nightly vulnerability scan of the latest release (blocking) and of `main` (warnings only).

## Release SBOM

Every release ships one machine-readable SBOM in **CycloneDX JSON**, named `sbom-vMajor.Minor.Patch.cdx.json` after its tag. The `sbom` job of [`release.yml`](../../../.github/workflows/release.yml) builds it from the lockfile, checks that it is well-formed and hands it to the `release` job, which attaches it to the draft GitHub Release beside the installers (see [Build and release](build-and-release.md)). The job is mandatory: the `release` job needs it, so a release without an SBOM cannot be created.

- `application/package-lock.json` is the single source. Always commit it and never add it to `.gitignore`; CI runs `npm ci`, which installs exactly the locked versions.
- The job stamps the tag's version into `package.json` first, so the root component of the SBOM matches the release.
- `npm sbom --package-lock-only` reads the lockfile directly, so the job needs no `npm ci` and the result is the same on every platform.

## Generate locally

```bash
cd application
npm sbom --sbom-format cyclonedx --package-lock-only > sbom-local.cdx.json
```

This needs the pinned npm (`devEngines` in `application/package.json`, see [Build and release](build-and-release.md)); any other npm stops with `EBADDEVENGINES`.

## CI check

`ci.yml` runs the same command, with the output discarded, as the step "Check SBOM generation". A broken lockfile therefore fails the pull request and not the release on the tag.

### `ESBOMPROBLEMS` / `missing: … required by @tailwindcss/oxide-wasm32-wasi`

`@tailwindcss/oxide-wasm32-wasi` is an optional platform package that **bundles** its dependencies (`bundleDependencies`). npm records bundled dependencies in the lockfile only when it extracts the tarball, which never happens on x64 or arm64 machines. `npm sbom --package-lock-only` then sees unresolved edges and aborts.

Fix: re-resolve the lockfile once as if on wasm32. That records the bundled entries (`node_modules/@tailwindcss/oxide-wasm32-wasi/node_modules/*`) and changes nothing else.

```bash
cd application
npm install --ignore-scripts --cpu=wasm32
npm ci                          # restore the normal node_modules for this platform
```

Normal `npm install` and `npm ci` keep these entries. They are typically lost when the Tailwind version changes, so repeat the fix after a Tailwind upgrade if CI flags it. Do not use `npm sbom --omit=optional` instead: it also drops non-optional packages (`@tiptap/pm`, `prosemirror-*`, `undici`, ...) from the SBOM.

## Nightly vulnerability scan

[`nightly-sbom-scan.yml`](../../../.github/workflows/nightly-sbom-scan.yml) runs every night at 03:17 UTC (and on demand) as two jobs of one matrix. Both run the same scanners and the same split into app and build tooling; they differ in what they scan and in what may stop them.

| Job (`target`) | Scans | Blocks? | Issue label |
|---|---|---|---|
| `release` | the SBOM of the latest release tag: the highest `vMajor.Minor.Patch` by semver, whatever the draft status of its GitHub Release; without a tag the job only prints a notice | yes, on findings in the app | `sbom-scan`, app findings only, one per release tag |
| `dev` | the lockfile of the default branch (`main`), the state the next release will ship | never, every finding only warns | `dev-scan`, app and build tooling findings, one issue "Dev SBOM scan: vulnerabilities on main" |

The release scan says what users have installed; the dev scan shows early what a fix on `main` already changed and what the next release would still carry. `fail-fast` is off, so one job never cancels the other.

Each scanner install is tried up to three times, because GitHub now and then answers with a 5xx error; an install that still fails, a failed SBOM check or failed count parsing fails the job, also the dev job. Archiving the reports can never fail it (see below).

### App and build tooling

The scanners read the whole SBOM, which also lists the build tooling (electron-builder, eslint, vitest and their dependencies). The step "Split findings into app and build tooling" sorts every finding by where its package ends up:

| Finding in | Means | Release job | Dev job |
|---|---|---|---|
| App | the package is in `npm ls --omit=dev --all` of the scanned lockfile, so it ships with the app (Electron counts here, it is part of the installer) | red run ("Fail run when the release has vulnerabilities in the app"), the finding in the job summary and in the `sbom-scan` issue | `::warning::`, job summary and `dev-scan` issue; the run stays green |
| Build tooling | any other package (dev dependencies only) | `::warning::` and a table "Build tooling findings" in the job summary, marked as not shipped; no issue, the run stays green | `::warning::`, job summary and `dev-scan` issue; the run stays green |

A package counts by name and version. `npm audit` runs twice: with `--omit=dev` for the app and in full; whatever only the full run reports is build tooling. A later run with findings updates its issue instead of opening a second one. When a job has nothing left to report, the step "Close resolved scan issues" closes the open issues of its label with a comment. If the list of shipped packages cannot be built, the job fails, because an empty list would file every finding under tooling.

### Obtaining the SBOM

The release job takes the SBOM asset of the release first. If that download fails, for example while the release is still a draft, the step regenerates the SBOM from the tag's `package-lock.json`; the dev job always generates it from the lockfile of `main`. `npm sbom` is deterministic from the lockfile, so the result describes the same dependency set. Before that each job installs the npm pin of the checked-out ref with the `pin-npm` action; tags from before the pin have neither the action nor `devEngines` and keep the npm bundled with Node.

### Four scanners

Each tool draws on a different advisory feed, so running all four catches advisories that a single source misses.

| Scanner | Data source |
|---|---|
| Grype | NVD and vendor feeds |
| OSV-Scanner | OSV.dev and GHSA |
| Trivy | NVD, Red Hat, Debian and GHSA |
| `npm audit` (on the lockfile) | GitHub Advisory Database |

### Report retention

Reports are archived only when there is something to read, and only as a best effort.

- On a clean night every report is a list of zeros that the summary already states, and the SBOM is reproducible from the tag. The upload is skipped, so quiet nights cost no storage.
- With findings in the app or in the build tooling, the reports are uploaded as one artifact per job, named `sbom-scan-reports-` plus the tag (release) or `sbom-dev-scan-reports-main` (dev), with a retention of 14 days. It also holds `findings.tsv` (every finding with its class), `app-packages.txt` and the app-only `npm-audit-app.json`.
- Artifacts are immutable: a later run that uploads the same name adds a copy. The step "Purge superseded scan artifacts" therefore deletes the earlier artifacts with its own job's prefix first, so the workflow holds one run's reports per job and not one per night.
- Both steps are `continue-on-error`. A full storage quota never turns a scan red; a failed upload is noted in the summary and the scanner counts stay the result.

## Updating dependencies

```bash
cd application
npm update       # within the declared semver ranges
npm audit --omit=dev   # known vulnerabilities in the packages shipped with the app
npm audit              # also the build tooling
```

Commit the updated `package-lock.json`. Never run `npm audit fix --force`: it "fixes" a transitive advisory by downgrading the direct package. A vulnerable transitive package can be pinned with an entry under `overrides` in `application/package.json`, as the existing entries are.

## Versioning

Tags follow `vMajor.Minor.Patch` (semver). The release workflow stamps the tag's number into `package.json` with `npm version` before it builds, so installers, SBOM and runtime-version files all refer to the same tag.
