"""Download the pretrained networks once, into ``PRETRAINED_DIR`` (default ``backend/pretrained``).

* ``resnet18.pth``: torchvision ResNet-18, ImageNet weights (IMAGENET1K_V1), ~45 MB.
* ``distilbert/``: ``distilbert-base-uncased`` model + tokenizer, ~260 MB.

The published files are copied byte for byte (never re-saved), so their sha256, which every
model records, is the same on every machine.

The Docker image runs this at build time; the app itself never downloads anything
(models are loaded with ``local_files_only``).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


DISTILBERT_REVISION = "12040accade4e8a0f71eabdb258fecc2e7e948be"  # pinned: same bytes everywhere


def main() -> None:
    from app.services.encoders import DISTILBERT, RESNET, pretrained_dir

    out = pretrained_dir()
    out.mkdir(parents=True, exist_ok=True)
    resnet = out / RESNET
    if not resnet.exists():
        import shutil

        import torch
        from torchvision.models import ResNet18_Weights

        url = ResNet18_Weights.IMAGENET1K_V1.url
        torch.hub.load_state_dict_from_url(url, check_hash=True, progress=False)  # verified download
        shutil.copyfile(Path(torch.hub.get_dir()) / "checkpoints" / url.rsplit("/", 1)[1], resnet)
    bert = out / DISTILBERT
    if not (bert / "model.safetensors").exists():
        from huggingface_hub import snapshot_download

        snapshot_download("distilbert/distilbert-base-uncased", revision=DISTILBERT_REVISION, local_dir=bert,
                          allow_patterns=["config.json", "model.safetensors", "tokenizer.json",
                                          "tokenizer_config.json", "vocab.txt"])
    print(f"pretrained networks in {out}")


if __name__ == "__main__":
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    main()
