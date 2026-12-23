"""Builds ios/MaiaHuman.mlmodelc from the official Maia-3 5M weights.

  git clone https://github.com/CSSLab/maia3 && git -C maia3 checkout 1e13597c
  python3.13 -m venv v && v/bin/pip install coremltools==9.0 torch==2.7.0 "numpy<2.4" chess huggingface_hub einops tqdm
  v/bin/python convert.py maia3
  xcrun coremlcompiler compile MaiaHuman.mlpackage ../ios --platform iOS --deployment-target 26.0

Full precision on purpose: with 16-bit floats some probabilities were off by
nearly 4 points, enough to change a grade between the phone and the Mac.
"""
import sys

import numpy as np
import torch
import coremltools as ct
from huggingface_hub import hf_hub_download

sys.path.insert(0, sys.argv[1])
from maia3 import uci
from maia3.model_registry import apply_model_config, resolve_model_spec

BATCH = 8
cfg = uci.parse_args(['--model', 'maia3-5m', '--device', 'cpu'])
apply_model_config(cfg, resolve_model_spec('maia3-5m'))
cfg.device = 'cpu'
cfg.checkpoint_path = hf_hub_download('UofTCSSLab/Maia3-5M', 'maia3-5m.pt', revision='b6559de2398d7140b985f28fd2c19fb5e47ddabe')


class Policy(torch.nn.Module):
    """The move output only. The model takes several past boards; with one, the original repeats it."""

    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, tokens, elo_self, elo_oppo):
        return self.model(tokens.repeat(1, 1, cfg.history), elo_self, elo_oppo)[0]


torch.backends.mha.set_fastpath_enabled(False)
example = (torch.zeros(BATCH, 64, 12), torch.full((BATCH,), 1500.0), torch.full((BATCH,), 1500.0))
with torch.no_grad():
    traced = torch.jit.trace(Policy(uci.load_model(cfg)).eval(), example)
ct.convert(
    traced,
    inputs=[
        ct.TensorType('tokens', (BATCH, 64, 12), dtype=np.float32),
        ct.TensorType('elo_self', (BATCH,), dtype=np.float32),
        ct.TensorType('elo_oppo', (BATCH,), dtype=np.float32),
    ],
    outputs=[ct.TensorType('logits', dtype=np.float32)],
    minimum_deployment_target=ct.target.iOS18,
    compute_precision=ct.precision.FLOAT32,
).save('MaiaHuman.mlpackage')
