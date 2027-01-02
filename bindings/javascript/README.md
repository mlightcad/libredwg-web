# libredwg-web

This is a DWG/DXF JavaScript parser based on libredwg. It can be used in browser and Node.js environments.

## Node ESM / TypeScript `NodeNext`

Published `lib/**/*.d.ts` (and the TypeScript sources that emit them) use explicit
`.js` relative import specifiers so consumers with `moduleResolution: "NodeNext"`
(for example `@mlightcad/libredwg-converter`) can resolve types correctly. 

- [Live demo](https://mlightcad.github.io/libredwg-web/)
- [API docs](https://mlightcad.github.io/libredwg-web/docs/)

## Build WebAssembly

Download and install emscripten according to [this doc](https://emscripten.org/docs/getting_started/downloads.html). Please make sure the following command is executed to activate `PATH` and other environment variables in the current terminal before building web assembly.

Download and install [automake](https://www.gnu.org/software/automake/)

Download and install [pnpm](https://pnpm.io)

All can also be installed using homebrew:

```bash
brew install emscripten
brew install automake
brew install pnpm
```

```bash
# Activate PATH and other environment variables for emscripten in the current terminal if needed
source ./emsdk_env.sh

# run autogen
./autogen.sh

# change directory
cd bindings/javascript

# Install npm dependencies to build JavaScript bindings for libredwg
pnpm install

# Check for dependencies, available tools, and system configurations and prepare the software package for building libredwg on a specific system
pnpm build:prepare

# Compile libredwg object files needed for WASM (src/ only).
# Full `make` also builds examples/programs; with --disable-json that fails
# in examples/dwgadd.c (undeclared dwg_read_json). WASM linking does not need them.
pnpm build:obj

# Use emscripten to build web assembly for libredwg
# (script/build-wasm.mjs: coalesces tsgen.wasm locals for --emit-tsd;
#  prefers this package's TypeScript 5.x over a global tsc 6+)
pnpm build:wasm

# Copy web assembly (wasm file and JavaScript glue code file) from build directory to distribution directory of this package
# (also refreshes wasm/.inputs-sha256 so CI can skip a redundant rebuild)
pnpm copy

# Build web assembly wrapper so that it is easier to use it
pnpm build
```

Committed wasm artifacts under `wasm/` are guarded by `wasm/.inputs-sha256`, a hash of
`embind/`, repo-root `src/` + `include/`, `script/build-wasm.mjs`, and the
`build:prepare` / `build:obj` / `build:wasm` script bodies. After changing those
inputs, run the steps above and commit `wasm/` (including `.inputs-sha256`).

- `pnpm wasm:check` — verify the stamp matches current inputs (used by CI on PRs).
- On `master`, if the stamp is stale, the **WASM** GitHub Actions workflow rebuilds
  (Emscripten via `emscripten-core/setup-emsdk`, currently 6.0.0), runs
  `pnpm build` / `pnpm test`, and pushes an updated `wasm/` commit. If you already
  rebuilt and committed the stamp locally, that workflow skips the rebuild.

In order to reduce the size of wasm file, JSON import/export is not included by
default when building web assembly (`--disable-json`). DWG write support and DXF
read support share LibreDWG's `USE_WRITE` gate, so the default `build:prepare`
enables write so `dxf_read_file` / `LibreDwg.dwg_read_data(..., Dwg_File_Type.DXF)`
work in WASM.

If you want to shrink the wasm further and do not need DXF reading or DWG
writing, add `--disable-write` back to `build:prepare`. To also drop DXF write
helpers, add `--disable-dxf`. To include JSON in/out, remove `--disable-json`.

## Usage

There are two approaches to use this package. No matter which approach to use, please do remember copying wasm file (libredwg.wasm) to the same folder as your JavaScript bundle file when deploying your application. 

```bash
npm install @mlightcad/libredwg-web
```

### Use Raw Web Assembly

The raw web assembly module (wasm file and JavaScript glue code file) is stored in folder [wasm](./wasm/). 

```javascript
import { createModule } from "@mlightcad/libredwg-web/wasm/libredwg-web.js";

// Create libredwg module
const libredwg = await createModule();

// Store file content to one temporary file and read it
const fileName = 'tmp.dwg';
libredwg.FS.writeFile(
  fileName,
  new Uint8Array(fileContent)
);
const result = libredwg.dwg_read_file(fileName);
if (result.error != 0) {
  console.log('Failed to open dwg file with error code: ', result.error);
}
libredwg.FS.unlink(fileName);

// Get pointer to Dwg_Data
const data = result.data;
```

### Use Web Assembly Wrapper

Web assembly wrapper is stored in folder [dist](./dist/). It provides one class `LibreDwg` to wrap the web assembly. This class provides

- Method to convert dwg data to [DwgDatabase](https://mlightcad.github.io/libredwg-web/docs/interfaces/database_database.DwgDatabase.html) instance with the strong type definition so that it is easy to use.
- More methods that the raw web assembly API doesn't provide. 

```typescript
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
const libredwg = await LibreDwg.create();
const dwg = libredwg.dwg_read_data(fileContent, Dwg_File_Type.DWG);
const db = this.libredwg.convert(dwg);

// Affter conversion, 'dwg' isn't needed any more. So you can call
// function 'dwg_free' to free its memory.
this.libredwg.dwg_free(db);
```

`convert` / `convertEx` accept `{ lazyBlocks: true }` for drawings with many
blocks. Model space and paper space are converted immediately; every other
block converts its entities the first time `entities` is read. Keep `dwg`
alive until those blocks are read. `dwg_free` converts any remaining lazy
blocks first. `JSON.stringify` and `postMessage` also read every block.

### Usage with node.js

```typescript
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web'
// manually reference the wasm directory
const libredwg = await LibreDwg.create(
  './node_modules/@mlightcad/libredwg-web/wasm/'
)
…
```

## Interfaces

There are two kinds of interfaces defined to access dwg/dxf drawing data. 

For `3DSOLID`, `REGION`, and generic `SURFACE` entities, binary ACIS data is
exposed as `sabBytes`, an owned `Uint8Array` that remains valid after `dwg_free`.
Legacy text ACIS data is available as `data`.

### Interfaces with prifix 'Dwg'

Those interfaces are much more easier to use with better data structure. It is quite similar to interfaces defined in project [@mlightcad/dxf-json](https://github.com/mlightcad/dxf-json). Those interfaces describe most of commonly used objects in the dwg/dxf drawing.

### Interfaces with prefix 'Dwg_'

Those interfaces are JavaScript version of `structs` defined in libredwg C++ code. Only a few `structs` have the correponding JavaScript interface. Most of them are defined to make it easier to convert libredwg data structure to [DwgDatabase](https://mlightcad.github.io/libredwg-web/docs/interfaces/database_database.DwgDatabase.html).

So it is recommend to use interfaces with prefix 'Dwg'.

## Demo App

One demo app is provided in folder [examples](./examples/). You can run the following command to launch it.

```javascript
pnpm demo
```
