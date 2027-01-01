"""EXP-0009. Summarise the independent PW43 batches in the current directory."""

import csv
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def read(g):
    with gzip.open(f"G{g}.json.gz") as f:
        return json.load(f)


def write(file, rows):
    with open(file, "w", newline="") as f:
        out = csv.DictWriter(f, fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)


def audit():
    table = []
    detail = []
    evidence = []
    prediction = []
    masks = []
    slices = []
    input_data = []
    for g in range(64):
        group = read(g)
        assert group["g"] == g and [v["w"] for v in group["worlds"]] == [i for i in range(30) if i != 22]
        worlds = {v["w"]: v for v in group["worlds"]}
        w = group["worlds"][8]
        assert (
            w["changed"] == 16
            and len(group["history"] if "history" in group else w["history"]) == 231
        )
        assert w["seams"] == w["uphill"] == w["portErrors"] == 0
        for j in [7, 9, 23]:
            assert worlds[j]["history"] == w["history"]
        d = np.array(w["vs0"]["byBatch"])
        order = np.array(group["order"])
        eight = np.array(group["surfaces"]["8"], dtype=object)
        blank = np.array(group["surfaces"]["0"], dtype=object)

        def shape(k):
            return 0 if k <= 0 else 1 if k <= 2 else k - 1

        binary = np.array(
            [shape(x) != shape(y) for x, y in zip(eight[:, 0], blank[:, 0])]
        )
        assert not binary[order <= 24].any()
        assert np.array_equal(np.bincount(order[binary], minlength=231), d)
        assert np.array_equal(blank[order <= 24], eight[order <= 24])
        distances = np.arange(25, 231)
        n = np.bincount(order, minlength=231)
        for t in distances:
            detail.append(
                dict(
                    group=g,
                    batch=t,
                    changed=d[t],
                    size=n[t],
                    cum_changed=d[25 : t + 1].sum(),
                    cum_n=n[25 : t + 1].sum(),
                )
            )
        for dist, (num, den) in w["vs0"]["bins"].items():
            masks.append(dict(group=g, distance=int(dist), changed=num, total=den))
        pts = np.array([(r["i"] // 64, r["i"] % 64) for r in group["observations"]])
        grid = np.indices((64, 64)).reshape(2, -1).T
        dist = np.abs(grid[:, None] - pts).sum(axis=2).min(axis=1)
        stop = np.where(binary)[0]
        slices.append(
            dict(
                group=g,
                max_distance=int(dist[stop].max()) if len(stop) else -1,
                first_batch=int(order[stop].min()) if len(stop) else -1,
                last_batch=int(order[stop].max()) if len(stop) else -1,
            )
        )
        for j, r in worlds.items():
            if j != 29:
                assert r["history"][:25] == w["history"][:25]
            q = r["Q"]
            assert q[0] is not None
            table.append(
                dict(
                    group=g,
                    world=j,
                    latitude=group["lat"],
                    rotation=g % 4,
                    fold=g // 16,
                    first=r["vs0"]["first"],
                    post=r["vs0"]["post"],
                    fine_diff=r["vs0"]["fine"],
                    full_diff=r["vs8"]["all"],
                    post_vs8=r["vs8"]["post"],
                    changed_draws=r["changed"],
                    mean_hgap_m=r["vs0"]["hMaE"],
                    vertices=r["vs0"]["vertices"],
                    Q1=q[0],
                    Q2=q[1],
                    Q4=q[2],
                    Q8=q[3],
                    Q16=q[4],
                    **{
                        f"n{k}": v
                        for k, v in zip(
                            [
                                "sea",
                                "pool",
                                "river",
                                "plain",
                                "upland",
                                "slope",
                                "steep",
                            ],
                            [r["fine"][2], r["fine"][1], r["fine"][0], *r["fine"][3:]],
                        )
                    },
                    **{f"class{k}": v for k, v in enumerate(r["counts"])},
                    **{
                        k: r[k]
                        for k in [
                            "lone",
                            "largest",
                            "meanRelief",
                            "sameBatch",
                            "across",
                            "seams",
                            "driftErrors",
                            "portErrors",
                            "uphill",
                            "wet",
                            "open",
                            "broken",
                            "sea",
                            "river",
                            "pools",
                            "ends",
                        ]
                    },
                    lottery=r["launch"][0],
                    activity=r["launch"][1],
                    seed=r["launch"][2],
                    batch_digest=hashlib.sha256(
                        "".join(r["history"]).encode()
                    ).hexdigest(),
                )
            )
            evidence.append([g, j, r["launch"], r["history"]])
        for i, p in enumerate(group["observations"]):
            assert order[p["i"]] == 25
            input_data.append(
                [
                    g,
                    p["i"],
                    p["free"],
                    p["votes"],
                    p["features"],
                    np.array(group["future"])[:, :, i].tolist(),
                ]
            )
    write("trajectories.csv", table)
    write("propagation.csv", detail)
    write("distance.csv", masks)
    write("extent.csv", slices)
    with gzip.GzipFile("evidence.json.gz", "wb", mtime=0) as f:
        f.write(json.dumps(evidence, separators=(",", ":")).encode())
    Path("futures.json").write_text(json.dumps(input_data, separators=(",", ":")))
    return table, slices, masks, detail, input_data


def predict(data):
    answers = []
    g = np.array([r[0] for r in data])
    X = np.array([r[4] for r in data])
    votes = np.array([r[3] for r in data]) + 1
    assert X.shape[0] == 64 * 16
    labels = np.array([r[5] for r in data])
    assert labels.shape == (1024, 32, 2)
    for index, w in enumerate((0, 8)):
        y = labels[:, :, index]
        yhot = np.eye(4)[y]
        outputs = {
            "prior": np.zeros((1024, 4)),
            "neighbours": votes / votes.sum(axis=1, keepdims=True),
            "boundary": np.zeros((1024, 4)),
        }
        for fold in range(4):
            valid = (g // 16) == fold
            train = ~valid
            assert len(set(g[train]) & set(g[valid])) == 0
            outputs["prior"][valid] = yhot[train].mean(axis=(0, 1))
            # Each training prefix has the same number of draws. Repeated outcomes stay in that fold.
            model = make_pipeline(
                StandardScaler(), LogisticRegression(alpha=1, max_iter=2000, tol=1e-7)
            )
            model.fit(np.repeat(X[train], 32, axis=0), y[train].ravel())
            assert list(model.classes_) == [0, 1, 2, 3]
            outputs["boundary"][valid] = model.predict_proba(X[valid])
        for key, p in outputs.items():
            assert np.allclose(p.sum(axis=1), 1)
            brier = ((p[:, None] - yhot) ** 2).sum(axis=-1).mean(axis=1)
            acc = (p.argmax(axis=1)[:, None] == y).mean(axis=1)
            n = yhot.sum(axis=1)
            pair = 1 - (n * (n - 1)).sum(axis=1) / (32 * 31)
            for a, row in enumerate(data):
                answers.append(
                    dict(
                        group=row[0],
                        world=w,
                        cell=row[1],
                        fold=row[0] // 16,
                        free=row[2],
                        model=key,
                        brier=brier[a],
                        accuracy=acc[a],
                        pair=pair[a],
                        observed_classes=np.count_nonzero(n[a]),
                        confidence=p[a].max(),
                        **{f"p{k}": v for k, v in enumerate(p[a])},
                    )
                )
    write("prediction.csv", answers)
    return answers


def analyse(table, slices, masks, detail, data):
    pred = predict(data)
    boot = (
        np.random.default_rng(90412).integers(0, 4, (10000, 16, 4)) * 16
        + np.arange(16)[None, :, None]
    )
    boot = boot.reshape(10000, 64)
    results = []

    def add(key, x):
        x = np.asarray(x, float)
        assert x.shape == (64,) and np.isfinite(x).all(), key
        mean = x.mean()
        ci = np.percentile(x[boot].mean(axis=1), [2.5, 97.5])
        jack = np.array(
            [
                np.mean(
                    [
                        np.delete(x[j::16], i // 16).mean()
                        if j == i % 16
                        else x[j::16].mean()
                        for j in range(16)
                    ]
                )
                for i in range(64)
            ]
        )
        d = dict(
            metric=key,
            mean=mean,
            lo=ci[0],
            hi=ci[1],
            median=np.median(x),
            p05=np.percentile(x, 5),
            p95=np.percentile(x, 95),
            min=x.min(),
            max=x.max(),
            leave_min=jack.min(),
            leave_max=jack.max(),
        )
        results.append(d)
        return x

    def v(w, k):
        return np.array([r[k] for r in table if r["world"] == w])

    def D(w):
        return v(w, "post") / 3695

    main = add("D", D(8))
    m = int(np.argmin(abs(v(8, "post") - np.median(v(8, "post")))))
    worst = int(np.argmax(main))
    ids = dict(median=m, max=worst, min=int(main.argmin()))
    assert not any(
        v(8, k).sum()
        for k in ["seams", "driftErrors", "uphill", "portErrors", "broken"]
    )
    for w in range(30):
        if w == 22:
            continue
        if w != 29:
            add(f"D{w}", D(w))
            add(f"first{w}", v(w, "first") / 16)
            add(f"post8_{w}", v(w, "post_vs8") / 3695)
        for k in [
            "Q1",
            "Q2",
            "Q4",
            "Q8",
            "Q16",
            "meanRelief",
            "lone",
            "largest",
            "class0",
            "class1",
            "class2",
            "class3",
        ]:
            den = 4096 if k.startswith("class") or k in ("lone", "largest") else 1
            add(f"{k}_{w}", v(w, k) / den)
        add(f"Qdelta_{w}", v(w, "Q1") - v(8, "Q1"))
        add(f"full8_{w}", v(w, "full_diff") / 4096)
    add("Qinteraction", v(25, "Q1") - v(20, "Q1") - v(19, "Q1") + v(8, "Q1"))
    add("Qgain", v(25, "Q1") - v(8, "Q1"))
    add("fineD", v(8, "fine_diff") / 3695)
    add("mae", v(8, "mean_hgap_m"))
    add("K", np.mean([D(j + 3) - D(j) for j in (2, 8, 14)], axis=0))
    add("P", np.mean([D(j + 12) - D(j) for j in (2, 5)], axis=0))
    for k in (1, 4):
        add(f"PxT{k}", D(k + 14) - D(k + 12) - D(k + 2) + D(k))
    add("persistence", D(26) - D(8))
    for h in (25, 32, 64, 128, 230):
        add(
            f"Dt{h}", [a["cum_changed"] / a["cum_n"] for a in detail if a["batch"] == h]
        )
    steps = [25, 26, 33, 65, 129, 231]
    for a, b in zip(steps, steps[1:]):
        pairs = (
            np.array([[r["changed"], r["size"]] for r in detail if a <= r["batch"] < b])
            .reshape(64, b - a, 2)
            .sum(axis=1)
        )
        add(f"next{a}", pairs[:, 0] / pairs[:, 1])
    for w in (0, 8):
        for mdl in ["prior", "neighbours", "boundary"]:
            pr = [r for r in pred if r["world"] == w and r["model"] == mdl]
            for k in ["brier", "accuracy", "pair", "observed_classes"]:
                add(
                    f"{mdl}{k}{w}",
                    np.array([r[k] for r in pr]).reshape(64, 16).mean(axis=1),
                )
    for x in ["prior", "neighbours"]:

        def losses(k):
            return (
                np.array(
                    [a["brier"] for a in pred if a["world"] == 8 and a["model"] == k]
                )
                .reshape(64, 16)
                .mean(axis=1)
            )

        add(f"gain{x}", losses(x) - losses("boundary"))
    write("estimates.csv", results)
    report = dict(
        ids=ids,
        changed_first=sum(v(8, "first") > 0).item(),
        changed_final=sum(main > 0).item(),
        exact_q_gain=int(sum(v(8, "Q1") < v(25, "Q1"))),
        median_changes=int(v(8, "post")[m]),
        min_changes=int(v(8, "post").min()),
        target_free=dict(Counter(x[2] for x in data)),
        first_after25=sum(r["first_batch"] > 25 for r in slices),
        no_difference=sum(r["first_batch"] < 0 for r in slices),
        fixed=sum(
            r["observed_classes"] == 1
            for r in pred
            if r["world"] == 8 and r["model"] == "prior"
        ),
        totals={
            w: {
                k: int(v(w, k).sum())
                for k in [
                    "post",
                    "first",
                    "sameBatch",
                    "across",
                    "wet",
                    "open",
                    "sea",
                    "river",
                    "ends",
                    "pools",
                    "broken",
                    "seams",
                    "portErrors",
                    "uphill",
                    "driftErrors",
                ]
            }
            for w in [8, 25, 24]
        },
    )
    print(report)
    Path("report.json").write_text(json.dumps(report, indent=2, default=int))
    for x in results:
        if x["metric"] in [
            "D",
            "first8",
            "D26",
            "K",
            "P",
            "Qgain",
            "mae",
            "fineD",
            "Q1_8",
            "Q1_25",
            "boundarybrier8",
            "priorbrier8",
            "neighboursbrier8",
            "boundarypair8",
            "boundaryaccuracy8",
        ]:
            print(
                x["metric"],
                *[round(x[k], 5) for k in ("mean", "lo", "hi", "median", "min", "max")],
            )


def check_cross():
    obs = np.genfromtxt("cross.csv", names=True, delimiter=",")
    assert len(obs) == 4096
    # Rows are seeds and columns are boundary contexts, as in the manuscript.
    assert np.array_equal(obs["context"], np.repeat(np.arange(64), 64))
    assert np.array_equal(obs["source"], np.tile(np.arange(64), 64))
    summary = []
    for field in ("mean_height_m", "water_share"):
        y = obs[field].reshape(64, 64).T
        for g in range(64):
            group = read(g)
            a = np.array(group["surfaces"]["8"], dtype=object)[
                np.array(group["order"]) == 25
            ]
            assert y[g, g] == (
                a[:, 1].sum() / 160
                if field == "mean_height_m"
                else (a[:, 0] <= 0).mean()
            )
        mu = y.mean()
        T = np.broadcast_to(y.mean(1)[:, None] - mu, y.shape)
        P = np.broadcast_to(y.mean(0)[None, :] - mu, y.shape)
        I = y - mu - T - P
        e = np.abs(y - (mu + T + P + I)).max()
        M = np.stack([T.ravel(), P.ravel(), I.ravel()])
        gram = M @ M.T / M.shape[1]
        orth = np.abs(np.tril(gram, -1)).max()
        assert orth < 1e-12 and e < 1e-12 and np.isclose(np.trace(gram), y.var())
        t, p, i = np.diag(gram) / y.var()
        summary.append(
            dict(
                response=field,
                mean=mu,
                variance=y.var(),
                seed=t,
                context=p,
                interaction=i,
                max_error=e,
                cross_product=orth,
            )
        )
    write("decomposition.csv", summary)


def record_counts():
    samples = {}
    with gzip.open("records.json.gz") as f:
        for g, i, t, y, h, k in json.load(f):
            a = samples.setdefault((g, i), [])
            assert t == 1 + len(a)
            a.append((y, h, k))
    out = []
    for g, i, free, _, _, labels in json.loads(Path("futures.json").read_text()):
        outcomes = samples.pop((g, i))
        assert [y[1] for y in labels] == [r[0] for r in outcomes]
        out.append(
            dict(
                group=g,
                cell=i,
                free=free,
                classes=len(set(x[0] for x in outcomes)),
                heights=len(set(x[1] for x in outcomes)),
                records=len(set(x[2] for x in outcomes)),
            )
        )
    assert len(out) == 1024 and not samples
    write("record-counts.csv", out)
    print("Distinct records", Counter(x["records"] for x in out))


def topology():
    out = []
    for g in range(64):
        a = read(g)
        order = np.array(a["order"]).reshape(64, 64)
        # Genesis has three issuance layers before ordinary coordinate order.
        def rank(z, x):
            return order[z, x], abs(z-32) + abs(x-32) if order[z, x] == 0 else 0, z, x

        for w in (8, 25):
            state = next(r for r in a["worlds"] if r["w"] == w)
            data = np.array(a["surfaces"][str(w)], dtype=object).reshape(64, 64, -1)
            outlets = 0
            if w == 8:
                for z, x in np.argwhere(data[:, :, 14] != None):
                    s = data[z, x, 14]
                    i = z + [0, 0, -1, 1][s]
                    j = x + [-1, 1, 0, 0][s]
                    if 0 <= i < 64 and 0 <= j < 64:
                        assert rank(i, j) > rank(z, x)
                        outlets += 1
                assert outlets + state["open"] == state["wet"]
            for k, d in enumerate([1, 2, 4, 8, 16]):
                qx, qz = np.array(state["unlike"][k]) / (64 * (64 - d) * state["perm"])
                assert np.isclose(state["Q"][k], (qx + qz) / 2)
                prefix = order <= 24
                boundary = int(
                    (prefix[1:, :] != prefix[:-1, :]).sum()
                    + (prefix[:, 1:] != prefix[:, :-1]).sum()
                )
                out.append(
                    dict(
                        group=g,
                        world=w,
                        distance=d,
                        Qx=qx,
                        Qz=qz,
                        frontier=boundary,
                        outlets=outlets,
                    )
                )
    write("directions.csv", out)


if __name__ == "__main__":
    analyse(*audit())
    check_cross()
    record_counts()
    topology()
