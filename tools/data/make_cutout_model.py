#!/usr/bin/env python3
"""Makes helper/onnx/birefnet-lite.onnx, the model that cuts the background out of a look's picture (developer only).

What it reads: BiRefNet's light model as rembg publishes it (MIT; the address and SHA-256 are below and in
helper/onnx/LICENSES.txt), given as the first argument. What it writes: the second argument. It sends nothing.
Needs onnx, onnxruntime and numpy from PyPI (onnx 1.24.0, onnxruntime 1.29.0 and numpy when this file was made).

The published file keeps 214 MB on disk and, on a CPU, 7.4 GB of memory for one picture. Neither is the model's own
need. No weight is trained or invented here; four rewrites of the same sums:
  1. Its 20 deformable convolutions were exported as about 60 small steps each, which gather every sample into memory.
     ONNX has the operation itself since opset 19 (DeformConv), and ONNX Runtime runs it.        7.4 GB -> 2.0 GB
  2. "Join these channels, then mix them 1x1" is the same as mixing each and adding up, and mixing before an enlargement
     is the same as after it (both are linear): the 480 MB joins at full size are gone.
  3. The three biggest deformable convolutions work through their input channels in parts.      -> about 1.6 GB
  4. Weights are stored as 8-bit numbers with a scale for each channel and are made 32-bit again as the model opens; the
     sums stay 32-bit.                                                                          214 MB -> 49 MB
1 to 3 give the published model's mask to within 0.00003 on two real Arsenal pictures. With 4 at most 0.34% of the
pixels change sides, on six of them (2026-12-25).
"""
import hashlib
import os
import sys
import tempfile

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper as oh, numpy_helper as nh, shape_inference

SOURCE = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx'
SOURCE_SHA256 = '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333'
PART_BYTES = 100 * 2 ** 20   # the most working memory one deformable convolution may ask for


def copy(kind, x):
    return kind.FromString(x.SerializeToString())


def model(nodes, graph, weights):
    """A model of these nodes, with only the nodes and weights its output needs."""
    while True:
        used = {i for n in nodes for i in n.input} | {o.name for o in graph.output}
        kept = [n for n in nodes if any(o in used for o in n.output)]
        if len(kept) == len(nodes):
            break
        nodes = kept
    used = {i for n in nodes for i in n.input}
    g = oh.make_graph([copy(onnx.NodeProto, n) for n in nodes], 'birefnet-lite',
                      [copy(onnx.ValueInfoProto, v) for v in graph.input], [copy(onnx.ValueInfoProto, v) for v in graph.output],
                      [copy(onnx.TensorProto, w) for w in weights if w.name in used])
    m = oh.make_model(g, opset_imports=[oh.make_opsetid('', 19)], ir_version=9)
    onnx.checker.check_model(m)
    return m


def shapes(m):
    """The size of every value, from a copy with its constants worked out."""
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'a.onnx'), os.path.join(d, 'b.onnx')
        onnx.save(m, a)
        o = ort.SessionOptions()
        o.optimized_model_filepath = b
        o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
        ort.InferenceSession(a, o, providers=['CPUExecutionProvider'])
        g = shape_inference.infer_shapes(onnx.load(b)).graph
    return {v.name: [x.dim_value for x in v.type.tensor_type.shape.dim] for v in list(g.value_info) + list(g.input) + list(g.output)}


def deformable(m):
    g = m.graph
    weights = {w.name: w for w in g.initializer}
    made = {o: n for n in g.node for o in n.output}
    extra, nodes = [], []
    blocks = [n.name[:-len('Floor')] for n in g.node if n.name.endswith('/atrous_conv/Floor')]

    def value(name):
        return nh.to_array(weights[name]) if name in weights else nh.to_array(made[name].attribute[0].t)

    for n in g.node:
        p = next((b for b in blocks if n.name.startswith(b)), None)
        if p is None or n.op_type == 'Constant' or '/offset_conv/' in n.name or '/modulator_conv/' in n.name or n.name in (p + 'Sigmoid', p + 'Mul'):
            nodes.append(n)
        elif n.name == p + 'Add_3':   # the block's last step: the mixed samples plus the bias
            conv = made[p + 'Conv_output_0']
            weight = conv.input[1]
            k = weights[weight].dims[2]
            bias = value(next(x for x in n.input if x != conv.output[0])).reshape(-1).astype(np.float32)
            assert bias.size == weights[weight].dims[0]
            extra.append(nh.from_array(bias, p + 'bias'))
            nodes.append(oh.make_node('DeformConv', [made[p + 'Pad_output_0'].input[0], weight, p + 'offset_conv/Conv_output_0', p + 'bias', p + 'Mul_output_0'],
                                      [n.output[0]], name=p + 'DeformConv', kernel_shape=[k, k], pads=[k // 2] * 4, strides=[1, 1], dilations=[1, 1], group=1, offset_group=1))
    assert len(blocks) == 20
    return model(nodes, g, list(g.initializer) + extra)


def unjoined(m):
    g, size = m.graph, shapes(m)
    weights = {w.name: w for w in g.initializer}
    nodes = list(g.node)
    made = {o: n for n in nodes for o in n.output}
    uses = {}
    for n in nodes:
        for x in n.input:
            uses[x] = uses.get(x, 0) + 1
    extra, gone, after, instead = [], set(), {}, {}
    for n in nodes:
        join = made.get(n.input[0]) if n.op_type == 'Conv' else None
        if join is None or join.op_type != 'Concat' or uses[join.output[0]] != 1:
            continue
        a = {x.name: x for x in n.attribute}
        if list(a['kernel_shape'].ints) != [1, 1] or a['group'].i != 1:
            continue
        w, at, parts = nh.to_array(weights[n.input[1]]), 0, []
        for k, x in enumerate(join.input):
            channels, big = size[x][1], made.get(x)
            extra.append(nh.from_array(w[:, at:at + channels].copy(), '%s/w%d' % (n.name, k)))
            at += channels
            enlarged = big is not None and big.op_type == 'Resize' and uses[x] == 1
            part, source = '%s/p%d' % (n.name, k), big.input[0] if enlarged else x
            steps = [oh.make_node('Conv', [source, '%s/w%d' % (n.name, k)], [part], name=part, kernel_shape=[1, 1])]
            if enlarged:
                gone.add(id(big))
                inputs = [part] + list(big.input[1:])
                if len(inputs) > 3 and inputs[3]:
                    inputs[3] = '%s/size%d' % (n.name, k)
                    extra.append(nh.from_array(np.array([1, w.shape[0]] + size[x][2:], np.int64), inputs[3]))
                r = oh.make_node('Resize', inputs, [part + '/big'], name=part + '/big')
                r.attribute.extend(big.attribute)
                steps.append(r)
                part += '/big'
            after.setdefault(source, []).append(steps)   # mixed as soon as it is made, so the wide value can go
            parts.append(part)
        assert at == w.shape[1]
        if len(n.input) > 2:
            extra.append(nh.from_array(nh.to_array(weights[n.input[2]]).reshape(1, -1, 1, 1), n.name + '/bias'))
            parts.append(n.name + '/bias')
        body, total = [], parts[0]
        for k, x in enumerate(parts[1:]):
            out = n.output[0] if k == len(parts) - 2 else '%s/s%d' % (n.name, k)
            body.append(oh.make_node('Add', [total, x], [out], name='%s/s%d' % (n.name, k)))
            total = out
        gone.add(id(join))
        instead[id(n)] = body
    ordered = []

    def put(n):
        ordered.append(n)
        for x in n.output:
            for steps in after.get(x, []):
                for s in steps:
                    put(s)
    for n in nodes:
        if id(n) not in gone:
            for s in instead.get(id(n), [n]):
                put(s)
    assert len(instead) == 6
    return model(ordered, g, list(g.initializer) + extra)


def in_parts(m):
    g, size = m.graph, shapes(m)
    weights = {w.name: w for w in g.initializer}
    nodes, extra = [], []
    for n in g.node:
        parts = 1
        if n.op_type == 'DeformConv':
            w = nh.to_array(weights[n.input[1]])
            high, wide = size[n.input[2]][2:]
            parts = int(np.ceil(w.shape[1] * w.shape[2] ** 2 * high * wide * 4 / PART_BYTES))
        if parts == 1:
            nodes.append(n)
            continue
        edge = np.linspace(0, w.shape[1], parts + 1).astype(int)
        extra.append(nh.from_array(np.diff(edge).astype(np.int64), n.name + '/split'))
        nodes.append(oh.make_node('Split', [n.input[0], n.name + '/split'], ['%s/x%d' % (n.name, i) for i in range(parts)], name=n.name + '/Split', axis=1))
        total = None
        for i in range(parts):
            extra.append(nh.from_array(w[:, edge[i]:edge[i + 1]].copy(), '%s/w%d' % (n.name, i)))
            y = '%s/y%d' % (n.name, i)
            d = oh.make_node('DeformConv', ['%s/x%d' % (n.name, i), '%s/w%d' % (n.name, i), n.input[2], n.input[3] if i == 0 else '', n.input[4]], [y], name=y)
            d.attribute.extend(n.attribute)
            nodes.append(d)
            if total is not None:
                out = n.output[0] if i == parts - 1 else '%s/a%d' % (n.name, i)
                nodes.append(oh.make_node('Add', [total, y], [out], name=out))
                y = out
            total = y
    return model(nodes, g, list(g.initializer) + extra)


def eight_bit(m):
    g = m.graph
    uses = {}
    for n in g.node:
        for k, x in enumerate(n.input):
            uses.setdefault(x, []).append((n.op_type, k))
    first, weights = [], []
    for t in g.initializer:
        a = nh.to_array(t)
        use = next((u for u in uses[t.name] if u[0] != 'Identity'), ('', 0))
        if a.dtype != np.float32 or a.size <= 4096 or a.ndim < 2 or use[0] not in ('MatMul', 'Conv', 'DeformConv'):
            weights.append(t)
            continue
        axis = a.ndim - 1 if use == ('MatMul', 1) else 0
        top = np.abs(a).max(axis=tuple(d for d in range(a.ndim) if d != axis))
        top[top == 0] = 1
        scale = (top / 127).astype(np.float32)
        shape = [1] * a.ndim
        shape[axis] = -1
        weights.append(nh.from_array(np.clip(np.rint(a / scale.reshape(shape)), -127, 127).astype(np.int8), t.name + '/8'))
        weights.append(nh.from_array(scale, t.name + '/scale'))
        first.append(oh.make_node('DequantizeLinear', [t.name + '/8', t.name + '/scale'], [t.name], name='wide/' + t.name, axis=axis))
    return model(first + list(g.node), g, weights)


def main():
    if len(sys.argv) != 3:
        sys.exit('usage: make_cutout_model.py <the published model> <the file to write>\n' + SOURCE)
    raw = open(sys.argv[1], 'rb').read()
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        sys.exit('that is not the published model (its SHA-256 is another)')
    m = eight_bit(in_parts(unjoined(deformable(onnx.load_from_string(raw)))))
    data = m.SerializeToString(deterministic=True)
    open(sys.argv[2], 'wb').write(data)
    print(len(data), 'bytes, SHA-256', hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    main()
