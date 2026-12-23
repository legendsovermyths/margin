# Maia-3 5M

`maia3-5m.onnx` predicts the move a player of a given rating would make. Margin uses it to judge moves by what players at your level find.

- **Model:** Maia-3 5M by Daniel Monroe, George Eilender, Philip Chalmers, Zhenwei Tang and Ashton Anderson (CSSLab, University of Toronto). [Code](https://github.com/CSSLab/maia3), [paper](https://arxiv.org/abs/2605.19091), [official weights](https://huggingface.co/UofTCSSLab/Maia3-5M).
- **This file:** the ONNX conversion `maia3-5m.fp32.onnx` from [bqrio/maia3-onnx](https://huggingface.co/bqrio/maia3-onnx), revision `923df9a2`, SHA-256 `02944645ab2454f628aa814887e5d4bdcd1b4f58b1aed6cfdbd1bbfbc55b7e4a`, unchanged.
- **Checked:** on 1,200 positions it gives the official PyTorch model's probabilities to within 0.01 points (`packages/core/bench/human.ts`). The iPhone's Core ML version, converted from the official weights, is within 0.07.
- **Licence:** GNU AGPL v3 (`LICENSE`). Its source is the repository above, at commit `1e13597c`.
