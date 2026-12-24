# The Listen voice

`v3/` is a copy of the Paradee v3 web bundle from https://mesmer.tools/free-tools/tts-generator, unmodified and
trimmed to the files the app loads. It is served as it is, outside the Vite build, and fetched only when somebody
presses Listen. `listen-worker.mjs` is ours.

- Licences of every file: `v3/LICENSES.md` (Apache-2.0). Credits: `NOTICE` at the root of the repository.
- Checksums as published by the author: `v3/SHA256SUMS`. Check with `cd v3 && sha256sum -c SHA256SUMS`.
- To update: put the new bundle in a new folder (`v4/`), since browsers cache these files, and point the worker at it.
