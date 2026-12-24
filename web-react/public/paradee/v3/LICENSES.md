# Licences of what is in this bundle

| files | origin | licence |
|---|---|---|
| `engine/` (pdn v3), `paradee.mjs`, `paradee-worker.mjs`, `player*.js`, `frontend/plx2.mjs`, `frontend/plx2_nn.wasm`, `frontend/misaki_lite.mjs`, `frontend/espeak_chain.mjs`, `frontend/tokenizer.mjs`, `check.mjs`, `example.html` | this project | Apache-2.0 (as this repository) |
| `models/v2g_v3.pdn`, `models/v3.pdn`, `models/v4.pdn` | Heart v3-generation weights | Apache-2.0 (as this repository) |
| `frontend/us.plx2` | compact lossless encoding of misaki 0.9.4 (github.com/hexgrad/misaki) `us_gold.json` + `us_silver.json` with built-in OOV G2P | Apache-2.0 |
| `frontend/tokenizer.json` | the release's `tokenizer.json`, unchanged | Apache-2.0 |
| `frontend/misaki.js` | Paradee repository, `web/misaki.js` | Apache-2.0 |
| `frontend/kokoro-phonemize.mjs` | kokoro.js `src/phonemize.js` (github.com/hexgrad/kokoro), optional eSpeak NG adapter | Apache-2.0 |

**Built-in OOV G2P, no eSpeak NG required.** `frontend/us.plx2` matches misaki's full US lexicon losslessly and includes a compact built-in out-of-vocabulary phonemizer (`plx2_nn.wasm`), so no GPL-3.0 eSpeak NG dependency is required. An optional `espeakUrl` / `espeak` loader is still supported if you wish to provide one.
