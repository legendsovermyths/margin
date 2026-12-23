# margin-human

Runs Maia-3 5M (what players of a given rating would play) on Core ML, for the iPhone app. `index.ts` returns the model's raw output; the encoding is shared with the desktop in `packages/core/human`.

- **Model:** converted from the [official weights](https://huggingface.co/UofTCSSLab/Maia3-5M) with `scripts/convert.py`. On 1,200 positions it is within 0.07 points of the original for every move.
- **CPU only,** so every device gets the same numbers. In the simulator two whole games got the same grades as on the Mac.
- **Why not ONNX Runtime,** as on the desktop: when this was built, `download.onnxruntime.ai`, where its iOS library comes from, served a certificate for another name.
- **Licence:** GNU AGPL v3 (`LICENSE`), like the model.
