# AGENTS.md

Guidance for automated coding agents (and humans) working in this repository.

LibreDWG is a GNU project (GPLv3+). Please follow the existing project
conventions in `README`, `CONTRIBUTING`, and `HACKING`.

## Scope / priorities

1. Keep changes minimal and targeted.
2. Prefer fixes that address root cause and add/adjust tests when feasible.
3. Avoid reformatting or mechanical churn unless explicitly requested.

## Repository overview

- C library and tools to read/write DWG.
- Primary build system: GNU Autotools (`autogen.sh`, `configure`, `make`).
- CMake also exists (`CMakeLists.txt`) but Autotools is the canonical path.
- Must be C99 safe, with -Werror. Esp. -Werror=declaration-after-statement

# Builds

Convenient build dirs are

- `.build-asan` to check OOB and leak errors. It is very slow though, unless
   you are using CC=rcc.
- `.build-tcc` to check any logical errors. It is very fast.

## Tests

- Prefer `make check` for validating changes.
- When adding features/bugfixes, include or update testcases when reasonable.
- If adequate test coverage is not possible, document why in the PR/commit message
  (mirrors `CONTRIBUTING`).
- ODA roundtrips are checked with `../json-check dwgfile` and `../dxf-check dwgfile`
  ODAFileConverter Command Line Format is:
  - Quoted Input Folder
  - Quoted Output Folder (must be different)
  - Output_version {"ACAD9","ACAD10","ACAD12","ACAD13","ACAD14","ACAD2000","ACAD2004","ACAD2007","ACAD2010","ACAD2013","ACAD2018"}
  - Output File type {"DWG","DXF","DXB"}
  - Recurse Input Folder {"0","1"}
  - Audit each file {"0","1"}
  [optional] Input files filter
    (default: "*.DWG;*.DXF")
  We set the first arg to the path of the input file, the second arg to some other path,
  Recurse to 0, Audit to 1 and the input file to the basename.

Best is to use and fix just dxf-check. json roundtrips are only helpful for <=r2000 files.
With dxf-check the original read is `.log`
The encoder log is `.dxf.log`
The resulting encoded file read is `.log.new`
You only need to read these logs, not stdout.
All the shell helpers, like log or dxf-check do not write to stdout, inspect the log files instead.
With dxf-check changed sources are automatically rebuilt, so no need call make.

## Formatting / linting

- The project formats C sources with `clang-format`.
- Use the repository helper script (see `HACKING`):

```sh
build-aux/clang-format.sh changed-file
```

Do **not** run formatting across unrelated files. If the formatting cannot
be fixed, e.g. in macros, surround the macro with `// clang-format off` and
`// clang-format on` markers. clang-format is not perfect.

## Generated files

Per `CONTRIBUTING`: do **not** include generated files in patches unless requested.
Instead, mention regeneration steps in the ChangeLog/commit message (e.g. "configure:
Regenerate.").

Common generated/derived artifacts include (non-exhaustive):
- `configure`, `Makefile.in`, `aclocal.m4`, `libtool`, `autom4te.cache/`
- build directories like `.build*`

## ChangeLog / commit message conventions

The repo contains a top-level `ChangeLog`, but day-to-day commits generally do not
edit it; release ChangeLogs are generated from commit logs (see `HACKING`).

When possible, write commit messages in GNU style:

- One-line summary
- Blank line
- Optional short discussion
- Per-file bullets for non-trivial changes
- Wrap the body at col 78

If referencing Savannah PRs, include text like `PR #NNNN`.
For Github issues reference it like `GH #NNNN`.

## Legal

This package is owned by the FSF.

- Significant contributions (roughly > 15 lines of code or docs) may require FSF
  copyright assignment or an appropriate disclaimer.
- See `CONTRIBUTING` and the GNU guidance linked there.

## Agent-specific safety rules

- Before making write operations, inspect `git status` and avoid clobbering local
  uncommitted work.
- Do not delete/clean untracked files (e.g. `.build*`, local archives, patches)
  unless explicitly requested.
- Never do `make clean` if you don't see a result. `make` in all .build* dirs
  besides .build-tcc can last >10m.
- Prefer incremental edits over rewriting entire files.
- If there is a ./AGENTS-gortex.md file, read that.

## WASM rebuild after C / embind changes

Committed artifacts live under `bindings/javascript/wasm/` and are guarded by
`bindings/javascript/wasm/.inputs-sha256`. Changing any of these inputs requires
a local WASM rebuild **and** committing the updated `wasm/` tree (including
`.inputs-sha256`), or PR CI will fail `pnpm wasm:check`:

- repo-root `src/`, `include/`
- `bindings/javascript/embind/`
- `bindings/javascript/script/build-wasm.mjs`
- `build:prepare` / `build:obj` / `build:wasm` script bodies in
  `bindings/javascript/package.json`

Human-oriented detail: `bindings/javascript/README.md`.

### Required Emscripten version

CI uses the version in `.github/workflows/wasm.yml`
(`EMSCRIPTEN_VERSION`, currently **6.0.0**). Local rebuilds must use that same
major.minor.patch. Check with:

```sh
emcc --version
```

### Reuse a local emsdk — do not download a new one

**Never** `git clone` emsdk, never install a second copy under `~/emsdk` or
`/tmp`, and never run `brew install emscripten` just for a rebuild, unless the
user explicitly asks.

Resolve emsdk in this order:

1. If `$EMSDK` is set and `emcc --version` matches CI → use it
   (`source "$EMSDK/emsdk_env.sh"`).
2. Else if `emcc` is already on `PATH` and the version matches CI → use it.
3. Else look for a sibling checkout: `../emsdk` relative to the repo root
   (`source ../emsdk/emsdk_env.sh`).
4. Else ask the user where their existing emsdk is.

Activate PATH for the current shell (example with `$EMSDK`):

```sh
source "$EMSDK/emsdk_env.sh"
hash -r
emcc --version   # must report the CI version (e.g. 6.0.0)
```

If `emcc` is present but the **version does not match** CI:

- Prefer upgrading/activating **inside that same emsdk tree**:
  `./emsdk install <CI_VERSION> && ./emsdk activate <CI_VERSION>`
  then `source ./emsdk_env.sh` again.
- Do **not** clone a parallel emsdk to get the right version.

Only if no usable emsdk exists anywhere should you stop and ask the user; do
not start a multi-hundred-MB download on your own.

### Rebuild commands

From the repo root, with matching `emcc` already on `PATH`:

```sh
cd bindings/javascript
pnpm install          # if node_modules is missing
pnpm build:prepare    # first time, or after emcc major/minor change / configure flags change
pnpm build:obj        # recompile src/ for WASM (needed after C/header edits)
pnpm build:wasm
pnpm copy             # updates wasm/ + refreshes .inputs-sha256
pnpm wasm:check
pnpm test             # JS tests; expect 52/52 when healthy
```

Notes for agents:

- After ordinary `src/` / `include/` / embind edits, `pnpm build:obj && pnpm build:wasm && pnpm copy` is usually enough if `build-wasm/` is already configured for the current emcc.
- Re-run `pnpm build:prepare` when switching Emscripten version (e.g. 4.x → 6.0.0) or when `build-wasm/` is missing/broken.
- Do **not** `make clean` / `pnpm clean` unless necessary; full WASM rebuilds are expensive.
- Commit these generated outputs when the user wants them on a PR:
  `bindings/javascript/wasm/libredwg-web.wasm`,
  `libredwg-web.js`, `libredwg-web.d.ts`, `.inputs-sha256`.
- `bindings/javascript/src/libredwg-web.js` is gitignored (copied for local use only).
