"""The helper process that runs torch for ``encoders`` (see its docstring for why it is separate).

Protocol: on stdin, 8-byte little-endian length + pickle of ``(op, kwargs)``; on stdout the same
framing around ``(True, result)`` or ``(False, message)``. Only torch, torchvision, transformers,
numpy and PIL are imported here, never LightGBM / XGBoost.

Every item is embedded alone at its own shape (no batching, no padding) on one thread in eval
mode, so the same input gives the same numbers in training, prediction and the notebook.
Fine-tuning trains only the network's last block (ResNet ``layer4``, DistilBERT's last
transformer layer) plus a temporary head, seeded; the earlier layers' outputs are computed once.
"""
from __future__ import annotations

import io
import pickle
import struct
import sys
import traceback

import numpy as np

IMAGE_SIZE = 112
TEXT_TOKENS = 128
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
FINETUNE_ROWS = 3_000
BATCH = 16

_loaded: dict = {}


def _torch():
    import torch

    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    return torch


# ── images ────────────────────────────────────────────────────────────────────

def _resnet(weights: str, tuned: bytes | None):
    key = ("resnet", weights, tuned)
    if key not in _loaded:
        torch = _torch()
        from torchvision.models import resnet18

        net = resnet18(weights=None)
        net.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
        if tuned:
            net.layer4.load_state_dict(torch.load(io.BytesIO(tuned), map_location="cpu", weights_only=True))
        net.fc = torch.nn.Identity()
        _loaded.clear()
        _loaded[key] = net.eval()
    return _loaded[key]


def _pixels(raw: bytes):
    from PIL import Image

    torch = _torch()
    img = Image.open(io.BytesIO(raw)).convert("RGB").resize((IMAGE_SIZE, IMAGE_SIZE), Image.BILINEAR)
    arr = (np.asarray(img, dtype=np.float32) / 255.0 - MEAN) / STD
    return torch.from_numpy(arr.transpose(2, 0, 1).copy()).unsqueeze(0)


def image_embed(items, tuned, weights):
    torch = _torch()
    net = _resnet(weights, tuned)
    with torch.no_grad():
        return [net(_pixels(raw))[0].numpy().astype(np.float64) for raw in items]


def _stem(net, x):
    x = net.maxpool(net.relu(net.bn1(net.conv1(x))))
    return net.layer3(net.layer2(net.layer1(x)))


def _subset(n: int, seed: int) -> np.ndarray:
    idx = np.arange(n)
    if n > FINETUNE_ROWS:
        idx = np.sort(np.random.default_rng(seed).choice(n, FINETUNE_ROWS, replace=False))
    return idx


def _head_and_loss(torch, task, y, dim):
    if task == "classification":
        k = int(np.max(y)) + 1
        return torch.nn.Linear(dim, max(k, 2)), torch.nn.CrossEntropyLoss(), torch.tensor(y, dtype=torch.long)
    return torch.nn.Linear(dim, 1), torch.nn.MSELoss(), torch.tensor(y, dtype=torch.float32).unsqueeze(1)


def _train(torch, block_params, head, loss_fn, forward, targets, n, epochs, seed):
    opt = torch.optim.AdamW([{"params": block_params, "lr": 1e-4}, {"params": head.parameters(), "lr": 1e-3}],
                            weight_decay=1e-4)
    rng = np.random.default_rng(seed)
    for _ in range(epochs):
        order = rng.permutation(n)
        for start in range(0, n, BATCH):
            batch = order[start:start + BATCH]
            opt.zero_grad()
            out = torch.cat([forward(int(i)) for i in batch])
            loss = loss_fn(head(out), targets[batch])
            loss.backward()
            opt.step()


def image_finetune(items, y, task, epochs, seed, weights):
    torch = _torch()
    torch.manual_seed(seed)
    from torchvision.models import resnet18

    net = resnet18(weights=None)
    net.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
    net.eval()  # batch-norm statistics stay the pretrained ones
    idx = _subset(len(items), seed)
    with torch.no_grad():
        cached = [_stem(net, _pixels(items[i])) for i in idx]
    for p in net.parameters():
        p.requires_grad_(False)
    for p in net.layer4.parameters():
        p.requires_grad_(True)
    head, loss_fn, targets = _head_and_loss(torch, task, np.asarray(y)[idx], 512)

    def forward(i):
        return torch.flatten(net.avgpool(net.layer4(cached[i])), 1)

    _train(torch, list(net.layer4.parameters()), head, loss_fn, forward, targets, len(idx), epochs, seed)
    buf = io.BytesIO()
    torch.save(net.layer4.state_dict(), buf)
    return buf.getvalue()


# ── text ──────────────────────────────────────────────────────────────────────

def _bert(weights: str, tuned: bytes | None):
    key = ("bert", weights, tuned)
    if key not in _loaded:
        torch = _torch()
        from transformers import AutoModel, AutoTokenizer

        folder = weights.rsplit("/", 1)[0]
        tok = AutoTokenizer.from_pretrained(folder, local_files_only=True)
        net = AutoModel.from_pretrained(folder, local_files_only=True)
        if tuned:
            net.transformer.layer[-1].load_state_dict(torch.load(io.BytesIO(tuned), map_location="cpu",
                                                                 weights_only=True))
        _loaded.clear()
        _loaded[key] = (tok, net.eval())
    return _loaded[key]


def _ids(tok, text: str):
    torch = _torch()
    ids = tok(text, truncation=True, max_length=TEXT_TOKENS, add_special_tokens=True)["input_ids"]
    return torch.tensor([ids], dtype=torch.long)


def text_embed(items, tuned, weights):
    torch = _torch()
    tok, net = _bert(weights, tuned)
    with torch.no_grad():
        return [net(input_ids=_ids(tok, t)).last_hidden_state[0].mean(0).numpy().astype(np.float64) for t in items]


def text_finetune(items, y, task, epochs, seed, weights):
    torch = _torch()
    torch.manual_seed(seed)
    tok, base = _bert(weights, None)
    from transformers import AutoModel

    net = AutoModel.from_pretrained(weights.rsplit("/", 1)[0], local_files_only=True).eval()
    idx = _subset(len(items), seed)
    last = net.transformer.layer[-1]
    with torch.no_grad():
        cached = []
        for i in idx:
            h = net.embeddings(_ids(tok, items[i]))
            for block in net.transformer.layer[:-1]:
                h = block(h)
            cached.append(h)
    for p in net.parameters():
        p.requires_grad_(False)
    for p in last.parameters():
        p.requires_grad_(True)
    last.train()  # dropout while learning
    head, loss_fn, targets = _head_and_loss(torch, task, np.asarray(y)[idx], net.config.dim)

    def forward(i):
        return last(cached[i])[0].mean(0, keepdim=True)

    _train(torch, list(last.parameters()), head, loss_fn, forward, targets, len(idx), epochs, seed)
    buf = io.BytesIO()
    torch.save(last.state_dict(), buf)
    return buf.getvalue()


OPS = {"image_embed": image_embed, "image_finetune": image_finetune,
       "text_embed": text_embed, "text_finetune": text_finetune}


def main() -> None:
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    sys.stdout = sys.stderr  # stray prints must not corrupt the framing
    while True:
        head = stdin.read(8)
        if len(head) < 8:
            return
        op, kwargs = pickle.loads(stdin.read(struct.unpack("<Q", head)[0]))
        try:
            reply = (True, OPS[op](**kwargs))
        except Exception as exc:  # reported to the caller as EncoderError
            traceback.print_exc()
            reply = (False, f"{type(exc).__name__}: {exc}")
        data = pickle.dumps(reply, protocol=pickle.HIGHEST_PROTOCOL)
        stdout.write(struct.pack("<Q", len(data)) + data)
        stdout.flush()


if __name__ == "__main__":
    main()
