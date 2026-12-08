"""
太悦印坊 A/B 实验：模拟数据试跑（分析流程验证，非真实实验结果）

目的：用模拟数据把 §3 的 A/B 分析流程完整跑一遍——验证指标定义、
分析方法与预设判定标准是否可操作，并暴露 2 个教室、2 周干预的
统计功效问题。模拟结果不作为"海报有效"的证据。

设计（全部为明确写出的假设，非真实数据）：
- 2 个教室：A 组（挂海报）与 B 组（对照），每组 20 名学生
- 时间：基线期 4 周 + 干预期 2 周；每名学生每周 2 节课
- 学生基础到课概率 ~ Beta(7.5, 2.5)（均值 0.75）；教室固定效应 A +0.02 / B -0.02（不随时间变化；未建模时变教室混杂）
- 海报效应（假设）：干预期内 A 组到课概率 +0.06
- 兴趣表达：每生每周 Poisson，基线均值 0.5；A 组干预期均值 1.5
- 商城访问：每生每周 Bernoulli，基线 0.30；A 组干预期 0.60
- 每节课消耗 1 课时；每生期初可用课时 20，6 周内无新增课时
- 积分：每节课 +10 分；满 100 分兑换 1 枚印章（扣 100 分）
- 护栏：教师每次兴趣记录耗时 2 分钟；投诉预设为 0 起（未建模）；每枚印章成本 15 元

分析：按组 × 时期计算指标；DiD（双重差分）估计干预效应；
学生层面 bootstrap（1000 次）给 DiD 的 95% 置信区间。
注意：只有 2 个教室，学生 bootstrap 区间不包含教室层面的不确定性，可能低估总不确定性
（教室层面的聚类无法估计），结论只能是方向性证据。

随机种子固定，可复现。
"""

from pathlib import Path

OUTPUT_DIR = Path(__file__).resolve().parent / "reproduced"
FIGURES_DIR = OUTPUT_DIR / "figures"
FIGURES_DIR.mkdir(parents=True, exist_ok=True)

import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

# ---- 中文字体：有 CJK 字体就用中文标签，否则用英文标签 ----
CJK_CANDIDATES = ["Noto Sans CJK SC", "Noto Sans CJK", "WenQuanYi Zen Hei",
                  "WenQuanYi Micro Hei", "Source Han Sans SC", "PingFang SC"]
available = {f.name for f in font_manager.fontManager.ttflist}
cjk_font = next((f for f in CJK_CANDIDATES if f in available), None)
if cjk_font:
    plt.rcParams["font.family"] = cjk_font
    plt.rcParams["axes.unicode_minus"] = False
    ZH = True
else:
    ZH = False
L = lambda zh, en: zh if ZH else en  # 标签语言切换

RNG = np.random.default_rng(20261208)
N_PER_CLASS = 20
BASE_WEEKS, INT_WEEKS = 4, 2
SESSIONS_PER_WEEK = 2
PKG_HOURS = 20
POINTS_PER_SESSION, REDEEM_COST, SEAL_PRICE_YUAN = 10, 100, 15
POSTER_EFFECT = 0.06          # 假设：海报使到课概率 +6 个百分点
CLASS_EFFECT = {"A": 0.02, "B": -0.02}

rows = []
for grp in ("A", "B"):
    base_p = RNG.beta(7.5, 2.5, size=N_PER_CLASS)  # 每名学生的基础到课概率
    points = np.zeros(N_PER_CLASS, dtype=int)
    for s in range(N_PER_CLASS):
        for w in range(1, BASE_WEEKS + INT_WEEKS + 1):
            period = "baseline" if w <= BASE_WEEKS else "intervention"
            p = float(np.clip(base_p[s] + CLASS_EFFECT[grp], 0.05, 0.98))
            if grp == "A" and period == "intervention":
                p = float(np.clip(p + POSTER_EFFECT, 0.05, 0.98))
            attended = int(RNG.binomial(SESSIONS_PER_WEEK, p))
            lam_interest = 0.5 if period == "baseline" else (1.5 if grp == "A" else 0.5)
            interest = int(RNG.poisson(lam_interest))
            p_mall = 0.30 if period == "baseline" else (0.60 if grp == "A" else 0.30)
            mall_visit = int(RNG.binomial(1, p_mall))
            points[s] += attended * POINTS_PER_SESSION
            redeemed = 0
            while points[s] >= REDEEM_COST:
                points[s] -= REDEEM_COST
                redeemed += 1
            rows.append(dict(group=grp, student=f"{grp}{s+1:02d}", week=w,
                             period=period, attended=attended,
                             sessions=SESSIONS_PER_WEEK,
                             interest=interest, mall_visit=mall_visit,
                             redeemed=redeemed, points_left=int(points[s])))
df = pd.DataFrame(rows)
df.to_csv(OUTPUT_DIR / "simulated_data.csv", index=False, encoding="utf-8-sig")

# ---- 指标：按组 × 时期汇总（full 为含全部周的学生-周表）----
def summarize(full, g, p):
    d = full[(full.group == g) & (full.period == p)]
    n_students = d["student"].nunique()
    n_weeks = d["week"].nunique()
    att_rate = d["attended"].sum() / d["sessions"].sum()
    hrs_per_student_week = d["attended"].sum() / n_students / n_weeks
    # 有效消课率（分时期）：分子为本期消耗课时，分母为本期初剩余可用课时之和
    # （基线与干预期长度不同，且分母随期初余额改变；不能直接比较该比例作为干预效应）
    before = (full[(full.group == g) & (full.week < d["week"].min())]
              .groupby("student")["attended"].sum())
    remaining = {st: PKG_HOURS - before.get(st, 0) for st in d["student"].unique()}
    eff_rate = d["attended"].sum() / sum(remaining.values())
    interest_pw = d["interest"].sum() / n_students / n_weeks
    redeem_pp = d["redeemed"].sum() / n_students
    penetration = d.groupby("student")["mall_visit"].max().mean()
    return dict(att_rate=att_rate, hrs_pw=hrs_per_student_week, eff_rate=eff_rate,
                interest_pw=interest_pw, redeem_pp=redeem_pp, penetration=penetration)

s = {(g, p): summarize(df, g, p)
     for g in ("A", "B") for p in ("baseline", "intervention")}
for k, v in s.items():
    print(k, {kk: round(vv, 4) for kk, vv in v.items()})

# ---- DiD：(A干预-A基线) - (B干预-B基线)，学生层面 bootstrap ----
def did(values, metric):
    a = values[("A", "intervention")][metric] - values[("A", "baseline")][metric]
    b = values[("B", "intervention")][metric] - values[("B", "baseline")][metric]
    return a - b

def bootstrap_did(metric, reps=1000):
    ests = []
    for _ in range(reps):
        sampled = {}
        for g in ("A", "B"):
            stu = RNG.choice(df[df.group == g]["student"].unique(),
                             size=N_PER_CLASS, replace=True)
            parts = []
            for k, st in enumerate(stu):  # 重抽到的同一学生改名，避免 ID 碰撞
                part = df[(df.group == g) & (df.student == st)].copy()
                part["student"] = f"{st}#{k}"
                parts.append(part)
            boot = pd.concat(parts, ignore_index=True)
            for p in ("baseline", "intervention"):
                sampled[(g, p)] = summarize(boot, g, p)
        ests.append(did(sampled, metric))
    return float(np.percentile(ests, 2.5)), float(np.percentile(ests, 97.5))

for metric, name in [("att_rate", "实际到课率 DiD"),
                     ("hrs_pw", "人均有效消课量/周 DiD")]:
    point = did(s, metric)
    lo, hi = bootstrap_did(metric)
    print(f"{name}: {point:+.4f}  95% CI [{lo:+.4f}, {hi:+.4f}]")

# ---- 护栏指标（干预期）----
d_int = df[df.period == "intervention"]
teacher_min = int(d_int["interest"].sum() * 2)
cost = int(d_int["redeemed"].sum() * SEAL_PRICE_YUAN)
print(f"护栏-干预期: 教师记录总耗时 {teacher_min} 分钟, "
      f"投诉 0 起, 奖励成本 {cost} 元 ({int(d_int['redeemed'].sum())} 枚印章)")
print(f"总样本: {len(df)} 学生-周, "
      f"干预期 A 组到课 {int(d_int[d_int.group=='A']['attended'].sum())} / "
      f"{int(d_int[d_int.group=='A']['sessions'].sum())} 节, "
      f"B 组 {int(d_int[d_int.group=='B']['attended'].sum())} / "
      f"{int(d_int[d_int.group=='B']['sessions'].sum())} 节")

# ---- 图 1：每周到课率趋势（两组，干预开始处画线）----
weekly = (df.groupby(["group", "week"])[["attended", "sessions"]].sum()
            .reset_index())
weekly["att_rate"] = weekly["attended"] / weekly["sessions"]
fig, ax = plt.subplots(figsize=(8, 4.2))
for g, mk in (("A", "o"), ("B", "s")):
    w = weekly[weekly.group == g]
    ax.plot(w["week"], w["att_rate"], marker=mk, label=L("A 组（海报）", "Group A (poster)") if g == "A"
            else L("B 组（对照）", "Group B (control)"))
ax.axvline(BASE_WEEKS + 0.5, color="gray", linestyle="--", linewidth=1)
ax.text(BASE_WEEKS + 0.6, 0.98, L("干预开始", "Intervention starts"),
        fontsize=9, color="gray", va="top")
ax.set_xlabel(L("周", "Week")); ax.set_ylabel(L("实际到课率", "Attendance rate"))
ax.set_title(L("模拟数据：每周实际到课率（基线 4 周 + 干预 2 周）",
               "Simulated data: weekly attendance rate (4-wk baseline + 2-wk intervention)"))
ax.set_ylim(0.4, 1.0); ax.legend(); ax.grid(alpha=0.3)
fig.tight_layout(); fig.savefig(FIGURES_DIR / "weekly_attendance.png", dpi=150); fig.savefig(FIGURES_DIR / "weekly_attendance.svg"); plt.close(fig)

# ---- 图 2：按组 × 时期到课率（柱状图）----
fig, ax = plt.subplots(figsize=(7, 4.2))
x = np.arange(2); width = 0.35
base = [s[("A", "baseline")]["att_rate"], s[("B", "baseline")]["att_rate"]]
inte = [s[("A", "intervention")]["att_rate"], s[("B", "intervention")]["att_rate"]]
ax.bar(x - width / 2, base, width, label=L("基线期", "Baseline"))
ax.bar(x + width / 2, inte, width, label=L("干预期", "Intervention"))
for i, v in enumerate(base + inte):
    ax.text(i % 2 + (width / 2 if i >= 2 else -width / 2), v + 0.015,
            f"{v:.1%}", ha="center", fontsize=10)
ax.set_xticks(x); ax.set_xticklabels([L("A 组（海报）", "Group A (poster)"),
                                     L("B 组（对照）", "Group B (control)")])
ax.set_ylabel(L("实际到课率", "Attendance rate")); ax.set_ylim(0, 1.05)
ax.set_title(L("模拟数据：基线期 vs 干预期到课率", "Simulated data: attendance rate, baseline vs intervention"))
ax.legend(); ax.grid(axis="y", alpha=0.3)
fig.tight_layout(); fig.savefig(FIGURES_DIR / "attendance_did.png", dpi=150); fig.savefig(FIGURES_DIR / "attendance_did.svg"); plt.close(fig)
print(f"复现文件已保存至 {OUTPUT_DIR}")
