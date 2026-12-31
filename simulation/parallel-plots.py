"""EXP-0009 paper figures from measured data. Run in the analysis directory."""

import csv
import gzip
import json
from pathlib import Path

import matplotlib as mpl

mpl.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import LinearSegmentedColormap, to_rgb
from matplotlib.lines import Line2D
from scipy.ndimage import gaussian_filter, map_coordinates

navy = "#193950"
sea = "#1D6D99"
teal = "#00786C"
rust = "#BA482C"
warm = "#DEA457"
slate = "#52687A"
faint = "#D4DFE2"
mpl.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 8.1,
        "axes.labelsize": 8,
        "axes.titlesize": 8.8,
        "axes.titleweight": "bold",
        "text.color": navy,
        "axes.labelcolor": navy,
        "xtick.color": slate,
        "ytick.color": slate,
        "xtick.labelsize": 7.5,
        "ytick.labelsize": 7.5,
        "xtick.major.size": 2,
        "ytick.major.size": 2,
        "axes.edgecolor": "#9FB3BD",
        "axes.linewidth": 0.62,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "pdf.fonttype": 42,
        "pdf.compression": 9,
        "axes.axisbelow": True,
        "legend.frameon": False,
        "legend.fontsize": 7.4,
        "lines.linewidth": 1.55,
        "axes.grid": False,
    }
)


def read(g):
    with gzip.open(f"G{g}.json.gz") as f:
        return json.load(f)


def records(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def save(fig, name, dpi=440):
    fig.savefig(
        name + ".pdf",
        dpi=dpi,
        metadata={"Creator": "EXP-0009", "CreationDate": None, "ModDate": None},
    )
    plt.close(fig)


def title(fig, x, y, label, name):
    fig.text(x, y, label, weight="bold", color=teal, size=9, va="top")
    fig.text(x + 0.037, y, name, weight="bold", size=8.8, va="top")


def blank(fig, rect):
    ax = fig.add_axes(rect)
    ax.set_axis_off()
    return ax


ids = json.loads(Path("report.json").read_text())["ids"]
chain = json.loads(Path("A0.json").read_text()) if Path("A0.json").exists() else None
measure = {
    r["metric"]: np.array([float(r[k]) for k in ("mean", "lo", "hi")])
    for r in records("estimates.csv")
}


def vertices(c):
    n = len(c)
    elev = np.empty((n + 1, n + 1))
    for i in range(4):
        x, z = i % 2, i // 2
        elev[z : z + n, x : x + n] = c[:, :, i]
    for i in range(4):
        x, z = i % 2, i // 2
        assert np.array_equal(elev[z : z + n, x : x + n], c[:, :, i])
    return elev / 10


def tilefield(g, w):
    a = (
        np.array(g["surfaces"][str(w)], dtype=object)[:, :7]
        .astype(float)
        .reshape(64, 64, 7)
    )
    return vertices(a[:, :, 3:7]), a[:, :, 0].astype(int)


def ledger():
    byxy = {(c["x"] - chain["cx"], c["z"] - chain["cz"]): c for c in chain["cells"]}
    cells = [byxy[x, z] for z in range(-8, 9) for x in range(-8, 9)]
    return vertices(
        np.array([c["cornersDm"] for c in cells]).reshape(17, 17, 4)
    ), np.array([c["terrain"] for c in cells]).reshape(17, 17)


def palette(lo, hi):
    if lo >= 0 or hi <= 0:
        colors = ["#0f315a","#14689E","#50B6C6","#9FDEDD"] if hi <= 0 else [
            "#277666","#6AA36B","#B0C47B","#E4CF8C","#D59B57","#A46847","#C7A18C","#E7D9CB","#FFFDFA"]
        return LinearSegmentedColormap.from_list("terrain", colors, N=2048)
    steps = [
        (lo, "#0f315a"),
        (lo * 0.4, "#14689E"),
        (lo * 0.09, "#50B6C6"),
        (-0.0001, "#9FDEDD"),
        (0, "#277666"),
        (0.13 * hi, "#6AA36B"),
        (0.26 * hi, "#B0C47B"),
        (0.38 * hi, "#E4CF8C"),
        (0.55 * hi, "#D59B57"),
        (0.72 * hi, "#A46847"),
        (0.85 * hi, "#C7A18C"),
        (0.94 * hi, "#E7D9CB"),
        (hi, "#FFFDFA"),
    ]
    return LinearSegmentedColormap.from_list(
        "terrain", [((k - lo) / (hi - lo), v) for k, v in steps], N=2048
    )


def heightfield(H, lo, hi, mpercell, angles=33):
    # Orthographic projection of a continuous piecewise bilinear heightfield.
    # Each column runs diagonally through the lattice. Retain only intersections
    # with no closer sample on the ray, then add a cut face at a fixed datum.
    n = len(H) - 1
    cmap = palette(lo, hi)
    s = np.sin(np.deg2rad(angles))
    c = np.cos(np.deg2rad(angles))
    sq = np.sqrt(2)
    limit = n / sq
    base = H.min() - 0.045 * n * mpercell
    V0 = -limit * s - H.max() * c / mpercell
    V1 = limit * s - base * c / mpercell
    W = 2000
    # fine normals for the projected shading, never for changing vertex elevations
    z, x = np.mgrid[0:n:1201j, 0:n:1201j]
    field = map_coordinates(H, [z, x], order=1)
    dz, dx = np.gradient(field, n / 1200 * mpercell)
    ambient = (field - gaussian_filter(field, 1200 / n * 1.4)) / mpercell

    def normals(dx, dz, a):
        light = (0.67 + 0.7 * dx + 0.24 * dz) / np.sqrt(1 + dx**2 + dz**2)
        return np.clip(0.58 + 0.64 * light + 0.10 * np.tanh(a), 0.42, 1.26)

    light = normals(gaussian_filter(dx, 1.8), gaussian_filter(dz, 1.8), ambient)

    def tint(field, light):
        rgb = cmap((field - lo) / (hi - lo))[:, :, :3]
        return (np.clip(rgb * light[:, :, None], 0, 1) * 255).astype("uint8")

    flat = tint(field, 0.55 + 0.45 * light)
    canvas = np.full((int((V1 - V0) * W / (2 * limit)), W, 3), 255, dtype=np.uint8)
    yp = np.linspace(V0, V1, len(canvas))
    U = np.linspace(-limit + limit / W, limit - limit / W, W)
    for start in range(0, W, 100):
        u = U[None, start : start + 100]
        d = np.linspace(-1, 1, 3200)[:, None] * (limit - np.abs(u))
        z = (d - u) / sq + n / 2
        x = (d + u) / sq + n / 2
        h = map_coordinates(H, [z, x], order=1, mode="nearest")
        v = s * d - c * h / mpercell
        shade = map_coordinates(
            light, [z * 1200 / n, x * 1200 / n], order=1, mode="nearest"
        )
        rgb = tint(h, shade)
        visible = np.minimum.accumulate(v[::-1], axis=0)[::-1] == v
        for j in range(u.size):
            ok = visible[:, j]
            vec = v[ok, j]
            first, end, foot = np.searchsorted(
                yp, [vec[0], vec[-1], d[-1, j] * s - base * c / mpercell]
            )
            col = canvas[:, start + j]
            col[first:end] = rgb[ok, j][np.searchsorted(vec, yp[first:end])]
            levels = (s * d[-1, j] - yp[end:foot]) * mpercell / c
            wall = cmap((levels - lo) / (hi - lo))[:, :3]
            side = 0.57 if u[0, j] < 0 else 0.39
            bed = np.array([0.22, 0.29, 0.34])
            color = (0.60 * wall + 0.40 * bed) * side + 0.06
            col[end:foot] = (255 * color).astype("uint8")
    r = np.nonzero((canvas < 255).any(axis=(1, 2)))[0]
    return flat, canvas[r[0] : r[-1] + 1], field


def landscape():
    fig = plt.figure(figsize=(6.50, 4.94))
    data = []
    for field in [tilefield(read(ids["median"]), 8), ledger()]:
        H, T = field
        span = float(np.ptp(H))
        scale = max(1, span / 6)
        step = next(k for k in [1,2,3,5,10,20,25,50,60,80,100] if k >= scale)
        lo = step * np.floor(H.min()/step)
        hi = step * np.ceil(H.max()/step)
        mp = round(max(1, 2.7*span/len(T)), 2)
        print("Relief", H.min(), H.max(), step, mp)
        data.append((field, lo, hi, mp, np.arange(lo, hi+1, step), step))
    for row, ((H, T), lo, hi, mp, ticks, step) in enumerate(data):
        assert lo <= H.min() <= H.max() <= hi
        y = 0.512 - row * 0.502
        flat, side, field = heightfield(H, lo, hi, mp)
        name = "G%02d   /   World 8" % ids["median"] if not row else "A0   /   Round 10"
        title(fig, 0.002, y + 0.481, "AC"[row], name)
        title(
            fig,
            0.368,
            y + 0.481,
            "BD"[row],
            f"Vertex relief   ·   {len(T)} × {len(T)} cells",
        )
        ax = blank(fig, [0, y + 0.006, 0.333, 0.438])
        ax.imshow(flat, extent=(0, len(T), len(T), 0), interpolation="antialiased")
        ax.contour(
            np.linspace(0, len(T), len(field)),
            np.linspace(0, len(T), len(field)),
            field,
            levels=np.arange(lo, hi, step),
            linewidths=0.29,
            colors="#253D3B",
            alpha=0.50,
        )
        ax.contour(
            np.linspace(0, len(T), len(field)),
            np.linspace(0, len(T), len(field)),
            field,
            levels=[0],
            linewidths=0.47,
            colors="#DDF8EE",
        )
        ax.set(ylim=(len(T), 0), xlim=(0, len(T)))
        ax = blank(fig, [0.350, y + 0.089, 0.648, 0.348])
        ax.imshow(side, interpolation="antialiased")
        ax = fig.add_axes([0.39, y + 0.046, 0.564, 0.021])
        ax.imshow(
            np.linspace(lo, hi, 2048)[None, :],
            aspect="auto",
            extent=(lo, hi, 0, 1),
            cmap=palette(lo, hi),
        )
        ax.set(yticks=[], xticks=ticks)
        ax.tick_params(pad=1.7, labelsize=7)
        for spine in ax.spines.values():
            spine.set_visible(False)
        fig.text(0.98, y + 0.046, "m", size=7.7, va="bottom")
    save(fig, "measured-relief")


def shape(t):
    return np.select([t <= 0, t <= 2, t == 3], [0, 1, 2], 3)


def contrasts():
    fig = plt.figure(figsize=(6.50, 4.16))
    palette = np.array(
        [
            to_rgb(c)
            for c in [
                "#216594",
                "#9EC48B",
                "#EAC47D",
                "#955144",
                "#E3E8E8",
                "#526C80",
                "#CD3925",
                "#047C83",
            ]
        ]
    )
    legend = [
        "Water",
        "Level",
        "Slope",
        "Steep",
        "Same",
        "Prefix",
        "Changed",
        "Batch 25",
    ]
    for label, col, x in zip(
        legend, palette, [0.01, 0.130, 0.248, 0.363, 0.482, 0.598, 0.717, 0.864]
    ):
        fig.add_artist(
            plt.Rectangle((x, 0.013), 0.022, 0.036, transform=fig.transFigure, fc=col)
        )
        fig.text(x + 0.029, 0.031, label, va="center", size=7.4)
    xs = np.arange(4) * 0.254 + 0.002
    for j, name in enumerate(["World 0", "World 8", "W8 vs. W0", "W26 vs. W0"]):
        title(fig, xs[j], 0.996, "ABCD"[j], name)
    for row, kind in enumerate(["median", "max"]):
        g = ids[kind]
        sample = read(g)
        order = np.array(sample["order"]).reshape(64, 64)
        y = 0.520 - 0.449 * row
        mats = [shape(tilefield(sample, w)[1]) for w in (0, 8, 26)]
        fig.text(
            0.003,
            y + 0.389,
            "G%02d   ·   %s" % (g, ["Median divergence", "Maximum divergence"][row]),
            size=7.8,
            color=slate,
            weight="bold",
            va="bottom",
        )
        for j, mat in enumerate([*mats[:2], mats[1], mats[2]]):
            ax = blank(fig, [xs[j], y, 0.234, 0.366])
            if j >= 2:
                diff = mat != mats[0]
                mask = np.select([diff, order <= 24, order == 25], [6, 5, 7], 4)
                assert (
                    diff.sum() == next(r for r in sample["worlds"] if r["w"] == (8 if j == 2 else 26))["vs0"]["post"]
                )
                rgb = palette[mask]
                fig.text(
                    xs[j],
                    y + 0.389,
                    f"{diff.sum():,}  ·  {100 * diff.sum() / 3695:.2f}%",
                    weight="bold",
                    size=7.8,
                    color=rust,
                    va="bottom",
                )
            else:
                rgb = palette[mat]
            ax.imshow(rgb, interpolation="none", origin="upper")
    save(fig, "branch-maps")


def interval(ax, x, rows, color, marker="o", size=4):
    v, lo, hi = np.array(rows).T
    ax.errorbar(
        x,
        v,
        yerr=[v - lo, hi - v],
        fmt=marker,
        ms=size,
        elinewidth=1.15,
        capsize=2.4,
        c=color,
        markeredgewidth=0.95,
    )


def scales():
    fig = plt.figure(figsize=(6.50, 4.02))
    traj = records("trajectories.csv")

    def values(w, m):
        return np.array([float(v[m]) for v in traj if int(v["world"]) == w])

    def panel(x, y):
        ax = fig.add_axes([x, y, 0.387, 0.318])
        ax.grid(axis="y", color=faint, linewidth=0.5)
        return ax

    for j, name in enumerate(
        [
            "When classes diverge",
            "Contributors and events",
            "Clustering by distance",
            "All 64 pairs of maps",
        ]
    ):
        title(fig, 0.007 + 0.509 * (j % 2), 0.99 - 0.501 * (j // 2), chr(65 + j), name)
    ax = panel(0.088, 0.601)
    xx = np.arange(5)
    ms = [measure[f"next{k}"] * 100 for k in [25, 26, 33, 65, 129]]
    ax.bar(xx, [a[0] for a in ms], width=0.65, color=["#A2D7CA"] + ["#BDCFDA"] * 4)
    interval(ax, xx[:1], ms[:1], teal)
    interval(ax, xx[1:], ms[1:], navy)
    ax.set(
        xticks=xx,
        xticklabels=["25", "26–32", "33–64", "65–128", "129–230"],
        xlabel="New cells by batch",
        ylim=(0, 8.25),
        yticks=[0, 2, 4, 6, 8],
        ylabel="Changed (%)",
    )
    ax.tick_params(axis="x", labelsize=6.8)
    ax = panel(0.604, 0.601)
    for k, col, marker in [(0, teal, "o"), (1, rust, "s")]:
        interval(
            ax,
            np.arange(3) + 0.1 * (2 * k - 1),
            [measure[f"D{w + 3 * k}"] * 100 for w in (2, 8, 14)],
            col,
            marker,
        )
    ax.legend(
        handles=[
            Line2D([], [], lw=0, marker=m, c=c, ms=4, label=f"{v} events")
            for m, c, v in [("o", teal, 16), ("s", rust, 32)]
        ],
        loc="upper left",
        ncol=2,
        handlelength=0.9,
        columnspacing=1.1,
        borderaxespad=0.15,
    )
    ax.set(
        xticks=range(3),
        xticklabels=[1, 4, 16],
        xlabel="Additional contributors",
        ylabel="Final change (%)",
        ylim=(0.7, 2.65),
        xlim=(-0.52, 2.52),
        yticks=[1, 1.5, 2, 2.5],
    )
    ax = panel(0.088, 0.105)
    ax.axhline(1, color=slate, lw=0.85, ls=(0, (3, 3)))
    for w, c, m, lab in [(25, rust, "s", "W25"), (8, teal, "o", "W8")]:
        ms = np.array([measure[f"Q{k}_{w}"] for k in [1, 2, 4, 8, 16]])
        ax.plot(xx, ms[:, 0], color=c, label=lab)
        interval(ax, xx, ms, c, m, 3.6)
    ax.set(
        xticks=xx,
        xticklabels=[1, 2, 4, 8, 16],
        xlabel="Separation (cells)",
        ylabel="Mismatch ratio",
        ylim=(0.345, 1.065),
        yticks=[0.4, 0.6, 0.8, 1],
    )
    ax.legend(loc="lower right", handlelength=1.2, borderaxespad=0.18)
    ax = panel(0.604, 0.105)
    D = values(8, "post") / 36.95
    gap = values(25, "Q1") - values(8, "Q1")
    ax.axhline(0, color=slate, lw=0.6)
    ax.axvline(D.mean(), color=slate, ls=":", linewidth=1)
    ax.axhline(gap.mean(), color=slate, ls=":", linewidth=1)
    ax.scatter(D, gap, s=16, fc=teal, alpha=0.7, ec="white", lw=0.35)
    for ix, k in enumerate(["median", "max"]):
        i = ids[k]
        ax.scatter(
            D[i], gap[i], s=31, marker="D", color=rust, ec="white", lw=0.6, zorder=4
        )
        ax.annotate(
            f"G{i:02}",
            (D[i], gap[i]),
            xytext=[(23, 15), (-28, 7)][ix],
            textcoords="offset points",
            color=rust,
            weight="bold",
            size=7.3,
            arrowprops={"arrowstyle": "-", "lw": 0.6, "color": rust},
        )
    ax.set(
        xlabel="W8 vs. W0 change (%)",
        ylabel=r"$Q_1$(W25) − $Q_1$(W8)",
        xticks=np.arange(0, 9, 2),
        xlim=(-0.35, 8.55),
    )
    save(fig, "world-effects")


def timing():
    fig = plt.figure(figsize=(6.5, 2.72))
    rows = chain["rounds"]
    y = np.arange(1, 11)
    title(fig, 0.001, 0.992, "A", "Execution by block height")
    title(fig, 0.513, 0.992, "B", "Local observations vs. beacon schedule")
    a, b = [fig.add_axes([x, 0.168, 0.414, 0.632]) for x in [0.060, 0.565]]
    for ax in (a, b):
        ax.set(ylim=(10.65, 0.35), yticks=y)
        ax.grid(axis="x", color=faint, lw=0.55)
        ax.axhspan(8.5, 9.5, fc="#FAEFE5", zorder=-1)
        ax.tick_params(axis="y", length=0)
        ax.spines["left"].set_visible(False)
    a.set_ylabel("Round")
    a.set(
        xticks=[0, 4, 8, 10, 12, 17], xlim=(-0.75, 18.65), xlabel="Blocks since opening"
    )
    b.set(
        xticks=[-4, -2, 0, 2, 4],
        xlim=(min(-4.45, min(r["orderLagMs"] for r in rows)/1000-0.4), max(4.6, max(r["observedLagMs"] for r in rows)/1000+0.4)),
        xlabel="Seconds from scheduled publication",
    )
    b.axvline(0, color=navy, lw=0.8, ls=(0, (3, 3)))
    for r in rows:
        t = r["t"]
        h0 = r["open"]
        close, end = r["H"] - h0, r["h"] - h0
        a.plot([0, close], [t, t], c="#93B5C6", lw=2.3, solid_capstyle="round")
        a.plot([close, end], [t, t], c=slate, lw=0.8)
        a.scatter([close, close + 2], [t, t], marker="s", color=navy, s=13, zorder=3)
        a.scatter(
            end,
            t,
            c=rust if r["expired"] else teal,
            marker="X" if r["expired"] else "D",
            s=19,
            zorder=4,
        )
        a.text(
            end + 0.65,
            t,
            "0" if r["expired"] else f"+{r['added']}",
            va="center",
            size=7.2,
            color=rust if r["expired"] else teal,
        )
        early, late = r["orderLagMs"] / 1000, r["observedLagMs"] / 1000
        b.plot([early, late], [t - 0.16, t - 0.16], color="#A7BDCA", lw=1)
        b.scatter(early, t - 0.16, c=teal, s=9, zorder=6)
        b.scatter(late, t - 0.16, fc="white", ec=navy, s=21, lw=1, marker="s", zorder=5)
        if not r["expired"]:
            b.scatter(
                (r["signatureObservedMs"] - r["release"]) / 1000,
                t + 0.24,
                color=rust,
                s=24,
                lw=0.7,
                marker="x",
                zorder=6,
            )
    for ax, labs in [
        (a, [("s", navy, "Samples"), ("D", teal, "Reveal"), ("X", rust, "Expiry")]),
        (b, [("o", teal, "H − 1"), ("s", navy, "H"), ("x", rust, "Signature")]),
    ]:
        ax.legend(
            handles=[
                Line2D(
                    [],
                    [],
                    marker=m,
                    lw=0,
                    ms=4.2,
                    c=c,
                    mfc="white" if ax == b and m == "s" else c,
                    label=l,
                )
                for m, c, l in labs
            ],
            bbox_to_anchor=(0.47, 1.17),
            loc="upper center",
            ncol=3,
            borderpad=0,
            handletextpad=0.35,
            columnspacing=1.3,
            handlelength=0.95,
        )
    save(fig, "chain-timing")


def atlas():
    from matplotlib.backends.backend_pdf import PdfPages
    from matplotlib.patches import Rectangle

    out = PdfPages(
        "world-atlas.pdf",
        metadata={
            "Title": "STDiff   |   Parallel worlds",
            "CreationDate": None,
            "ModDate": None,
        },
    )
    g = read(ids["median"])
    order = np.array(g["order"]).reshape(64, 64)
    colors = [sea, "#9EC48B", "#EAC47D", "#955144"]

    def page(ix, heading, deck):
        fig = plt.figure(figsize=(8.5, 10.6))
        fig.text(
            0.065,
            0.949,
            "STDiff    /    PARALLEL WORLDS",
            weight="bold",
            size=10,
            color=teal,
        )
        fig.text(
            0.936, 0.949, f"PLATE   {ix:02}    /    03", ha="right", size=9, color=slate
        )
        fig.text(0.062, 0.895, heading, weight="bold", size=21)
        fig.text(0.065, 0.862, deck, size=10, color=slate)
        fig.add_artist(
            Line2D(
                [0.065, 0.935],
                [0.839, 0.839],
                lw=0.8,
                color=faint,
                transform=fig.transFigure,
            )
        )
        fig.add_artist(
            Line2D(
                [0.065, 0.935],
                [0.061, 0.061],
                lw=0.8,
                color=faint,
                transform=fig.transFigure,
            )
        )
        fig.text(
            0.065,
            0.033,
            "MY AI WORLD    /    RESEARCH SUPPLEMENT",
            size=8,
            color=slate,
            weight="bold",
        )
        fig.text(
            0.935,
            0.033,
            "EXP-0009     ·     TERRAIN RECORDS",
            size=8,
            color=slate,
            ha="right",
        )
        return fig

    def done(fig):
        out.savefig(fig, dpi=325)
        plt.close(fig)

    def key(fig, rows, y=0.095):
        xx = np.linspace(0.065, 0.934, len(rows) + 1)
        for x, (c, label) in zip(xx, rows):
            fig.add_artist(
                Rectangle((x, y), 0.016, 0.013, transform=fig.transFigure, fc=c)
            )
            fig.text(x + 0.023, y + 0.0065, label, size=8.6, va="center")

    def note(fig, y, lines):
        for j, line in enumerate(lines):
            fig.text(0.065, y - j * 0.019, line, size=9.3, color=slate)

    fig = page(
        1,
        "A shared frontier, three futures",
        f"G{ids['median']:02d}   /   White marks the shared prefix. Δ counts cells with a different class from W0.",
    )
    worlds = [0, 8, 26]
    ts = [25, 64, 230]
    A = np.array([shape(tilefield(g, w)[1]) for w in worlds])
    for j, t in enumerate(ts):
        fig.text(
            0.065 + j * 0.298, 0.81, f"BATCH   {t}", color=teal, size=9, weight="bold"
        )
        fig.text(
            0.335 + j * 0.298, 0.81, f"{(order <= t).sum():,} cells", ha="right", size=9
        )
        for k, w in enumerate(worlds):
            m = A[k]
            dy = 0.57 - 0.237 * k
            ax = blank(fig, [0.065 + 0.298 * j, dy, 0.271, 0.2173])
            rgb = np.array([to_rgb(c) for c in colors])[m]
            rgb[order > t] = to_rgb("#EEF2F4")
            ax.imshow(rgb, interpolation="none")
            if k == 0:
                ax.contour(
                    (order <= 24).astype(float), [0.5], colors="white", linewidths=0.65
                )
            else:
                mask = (order <= t) & (m != A[0])
                ax.contour(
                    (order <= 24).astype(float), [0.5], colors="white", linewidths=0.65
                )
                ax.text(
                    0.98,
                    0.98,
                    f"{int(mask.sum()):,} Δ",
                    color=navy,
                    ha="right",
                    va="top",
                    size=8.2,
                    weight="bold",
                    transform=ax.transAxes,
                    bbox=dict(facecolor="white", edgecolor="none", pad=2),
                )
            if j == 0:
                fig.text(
                    0.045,
                    dy + 0.1085,
                    ["W0   /   Control", "W8   /   Once", "W26   /   Repeated"][k],
                    ha="center",
                    va="center",
                    weight="bold",
                    rotation=90,
                    size=9.3,
                )
    key(
        fig,
        [
            *zip(colors, ["Water", "Level land", "Slope or shore", "Steep"]),
            ("#EEF2F4", "Unrevealed"),
        ],
        0.067,
    )
    # The map is full size even before the boundary has reached its limits.
    done(fig)
    s = g["surfaces"]["8"]
    links = {
        i: i + [-1, 1, -64, 64][r[14]]
        for i, r in enumerate(s)
        if r[14] != None
        and 0 <= (i % 64) + [-1, 1, 0, 0][r[14]] < 64
        and 0 <= (i // 64) + [0, 0, -1, 1][r[14]] < 64
    }

    def follow(i):
        path = [i]
        while i in links:
            i = links[i]
            assert i not in path
            path.append(i)
        return path

    path = max((follow(i) for i in sorted(links)), key=len)
    assert len(path) >= 6
    tail = np.array(path[-6:])
    left, top = (tail % 64).mean(), (tail // 64).mean()
    left, top = np.clip([left, top], 3, 60) - 3.5
    with open("river.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            ["index", "id", "x", "z", "batch", "ground_dm", "water_dm", "outlet_dm"]
        )
        for j, i in enumerate(path):
            w.writerow(
                [
                    j + 1,
                    i,
                    i % 64 - 32,
                    i // 64 - 32,
                    order.flat[i],
                    s[i][1],
                    s[i][13],
                    s[i][15],
                ]
            )
    fig = page(
        2,
        "The river at the rising bank",
        f"G{ids['median']:02d}   /   World 8     ·     Longest observed drainage path, ordered by downstream distance",
    )
    title(fig, 0.065, 0.811, "A", "Route on the 64 × 64 map")
    title(fig, 0.524, 0.811, "B", "Last six cells")
    for col in range(2):
        ax = blank(fig, [0.065 + 0.458 * col, 0.445, 0.41, 0.325])
        ax.imshow(np.array([to_rgb(c) for c in colors])[A[1]], interpolation="none")
        xs = np.array(path) % 64
        zs = np.array(path) // 64
        ax.plot(xs, zs, c=navy, lw=3.7)
        ax.plot(xs, zs, c="#E5FAFF", lw=1.8)
        if col:
            ax.set(xlim=(left, left+7), ylim=(top+7, top))
            for j in range(len(path)-6, len(path)):
                ax.text(
                    xs[j],
                    zs[j],
                    str(j + 1),
                    size=8.2,
                    weight="bold",
                    color=navy,
                    va="center",
                    ha="center",
                    bbox=dict(
                        facecolor="white",
                        edgecolor=navy,
                        boxstyle="circle,pad=.28",
                        lw=0.75,
                    ),
                )
        else:
            ax.add_patch(Rectangle((left, top), 7, 7, fc="none", ec=navy, lw=1))
            ax.scatter(xs[0], zs[0], s=40, c=rust, ec="white", zorder=4)
    title(fig, 0.065, 0.407, "C", "Ground, water and outlet elevations")
    ax = fig.add_axes([0.137, 0.219, 0.769, 0.147])
    ground = np.array([s[i][1] for i in path]) / 10
    centers = np.array([s[i][13] for i in path[:-1]]) / 10
    levels = np.array([s[i][15] for i in path[:-1]]) / 10
    xx = np.arange(1, len(path) + 1)
    ax.fill_between(xx, min(ground.min(),levels.min()) - 1, ground, color="#F7EDDC")
    ax.plot(
        xx, ground, color="#A16B36", lw=1.6, marker="o", ms=3.8, label="Mean ground"
    )
    ax.plot(
        np.column_stack([xx[:-1], xx[:-1] + 0.5]).ravel(),
        np.column_stack([centers, levels]).ravel(),
        c=sea,
        lw=1.0,
    )
    ax.scatter(
        xx[:-1], centers, color=sea, marker="o", s=9, zorder=4, label="Centre water"
    )
    ax.scatter(
        xx[:-1] + 0.5,
        levels,
        ec=sea,
        fc="white",
        s=11,
        lw=0.9,
        marker="s",
        zorder=4,
        label="Outlet",
    )
    ax.set(
        xlim=(0.65, len(path)+0.35),
        ylim=(min(ground.min(), levels.min())-1, ground.max()+0.25*np.ptp(ground)+1),
        ylabel="Elevation (m)",
        xlabel="Cell along the route",
        xticks=xx[::max(1,len(path)//11)],
    )
    ax.legend(loc="upper right", ncol=3)
    ax.grid(axis="y", color=faint, lw=0.5)
    note(
        fig,
        0.15,
        [
            f"The red dot marks cell 1. The box encloses cells {len(path)-5} to {len(path)} along the longest observed route.",
            f"The last outlet is at {levels[-1]:.1f} m. Ground in the receiving cell is at {ground[-1]:.1f} m.",
            f"Connecting to a common centre would require a {ground[-1]-levels[-1]+0.1:.1f} m cut. The limit is 2.0 m." if s[path[-1]][12] == 2 else "Only the observed reach is shown.",
        ],
    )
    done(fig)
    fig = page(
        3,
        "What a summary statistic misses",
        f"G{ids['median']:02d}   /   Spatial ablations     ·     Class stability and drainage checks across 64 groups",
    )
    for j, (w, name) in enumerate(
        [
            (8, "Full"),
            (19, "No trend"),
            (20, "No smoothing"),
            (21, "No height shocks"),
            (25, "No trend or smoothing"),
            (29, "One cell at a time"),
        ]
    ):
        x = 0.065 + (j % 3) * 0.298
        y = 0.571 - (j // 3) * 0.26
        fig.text(x, y + 0.228, "W%d    %s" % (w, name), weight="bold", size=9.4)
        ax = blank(fig, [x, y, 0.271, 0.2174])
        ax.imshow(
            np.array([to_rgb(c) for c in colors])[shape(tilefield(g, w)[1])],
            interpolation="none",
        )
    key(
        fig,
        list(zip(colors, ["Water", "Level land", "Slope or shore", "Steep"])),
        0.281,
    )
    title(fig, 0.065, 0.246, "A", "Class stability over 32 futures")
    title(fig, 0.535, 0.246, "B", "Destination of recorded outlets")
    ax = fig.add_axes([0.167, 0.126, 0.284, 0.08])
    for i, free in enumerate([1, 2]):
        a = np.array(
            [
                int(q["classes"])
                for q in records("record-counts.csv")
                if int(q["free"]) == free
            ]
        )
        fr = (a == 1).mean()
        ax.barh(i, 100, color="#DFE9E9", height=0.6)
        ax.barh(i, 100 * fr, color=teal, height=0.6)
        ax.text(100 * fr + 1.8, i, f"{100 * fr:.1f}%", va="center", size=7.6)
    ax.set(
        yticks=[0, 1],
        yticklabels=["1 free corner", "2 free corners"],
        xticks=[0, 25, 50, 75, 100],
        xlim=(0, 100),
        xlabel="One class in all futures (%)",
    )
    t = json.loads(Path("report.json").read_text())["totals"]["8"]
    for i, (key_, label) in enumerate(
        [
            ("river", "Flow onward"),
            ("sea", "Reach sea"),
            ("pools", "Separate pools"),
            ("ends", "Retained locally"),
            ("open", "Beyond map"),
        ]
    ):
        y = 0.206 - i * 0.027
        fig.text(0.535, y, label, va="center", size=8.2)
        fig.add_artist(
            Rectangle(
                (0.69, y - 0.006),
                0.175 * t[key_] / t["wet"],
                0.012,
                transform=fig.transFigure,
                fc=sea if i < 4 else slate,
            )
        )
        fig.text(
            0.934, y, f"{t[key_]:,}", ha="right", va="center", size=8.5, weight="bold"
        )
    done(fig)
    out.close()


def evolution():
    import re
    import cairosvg

    a = json.loads(Path("harvest.json").read_text())
    assert a["g"] == ids["median"]
    g = read(a["g"])
    assert a["baseline"] == g["worlds"][0]["history"]
    order = np.array(g["order"]).reshape(64, 64)
    base = shape(tilefield(g, 0)[1])
    branch = np.array(a["classes"]).reshape(64, 64)
    diff = base != branch
    assert np.array_equal(np.bincount(order[diff], minlength=231), a["differences"])
    colors = ["#216594", "#9ec48b", "#eac47d", "#955144"]

    def paint(match):
        label, batch = match[2], int(match[3])
        mask = order <= batch
        content = []
        outline = []
        for z,x in zip(*np.where(mask)):
            for dz,dx in [(0,-1),(0,1),(-1,0),(1,0)]:
                if not (0<=z+dz<64 and 0<=x+dx<64 and mask[z+dz,x+dx]):
                    outline.append(f"M{x-32+max(0,dx)} {z-32+max(0,dz)}" + ("v1" if dx else "h1"))
        line = "".join(outline)
        if label != "changed":
            content.append(f'<path d="{line}" fill="none" stroke="white" stroke-width="2.06"/>')
        data = diff if label == "changed" else branch if label == "W0-prime" else base
        for k,c in enumerate(["#e3e9ec","#c33524"] if label == "changed" else colors):
            paths = []
            for z,row in enumerate(mask & (data==k)):
                ends = np.flatnonzero(np.diff(np.r_[False,row,False]))
                for x,end in ends.reshape(-1,2):
                    paths.append(f"M{x-32} {z-32}h{end-x}v1h{x-end}Z")
            if paths:
                width = 1.25 if c=="#c33524" else 0.065
                content.append(f'<path fill="{c}" stroke="{c}" stroke-width="{width}" d="{"".join(paths)}"/>')
        content.append(f'<path d="{line}" fill="none" stroke="#19374c" stroke-width="0.35"/>')
        return match[1] + "\n" + "\n".join(content) + "\n</g>"

    template = Path("evolution-template.svg").read_text()
    svg, n = re.subn(r'(<g id="(shared|changed|W0|W0-prime)-(\d+)"[^>]*>)\s*</g>',paint,template)
    assert n == 10
    desc = [f"G{a['g']:02d}. The two branches share 401 cells through batch 24."]
    for t in [25,64,230]:
        count = int((diff & (order <= t)).sum())
        text = f"{count} cell" + ("s" if count != 1 else "")
        desc.append(f"Batch {t} has a cumulative difference of {text}.")
        svg = svg.replace(">COUNT<", f">{text}<", 1)
    svg = svg.replace("</desc>", " ".join(desc)+"</desc>")
    Path("world-evolution.svg").write_text(svg)
    cairosvg.svg2pdf(bytestring=svg.encode(),write_to="world-evolution.pdf")


if __name__ == "__main__":
    contrasts()
    scales()
    atlas()
    evolution()
    if chain:
        timing()
        landscape()
