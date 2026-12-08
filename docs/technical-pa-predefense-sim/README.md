# 预答辩模拟证据包

- [实验聚焦报告](REPORT.md)
- 原始 simulated_data.csv、原始图表保留，不迁移、不覆盖。
- Python单次复现：安装 numpy pandas matplotlib 后执行 `python simulate_ab.py`，输出至 reproduced/。原始随机种子不变，修正注释和路径。
- 重复模拟及有限设计敏感性：Node.js 18+ 执行 `node monte_carlo.js`；输出 summary/trials CSV（6场景×1000次）。这是到课边际模型的独立复现，不是原Python联合随机流的逐行替代。
- `monte_carlo_trials.csv` 中 estimate、actual、error、lo、hi 均为比例（0.01=1pp）；缺失区间为空，表示未估计。summary中 pp 字段为百分点，rate/coverage字段为比例。
- 基线场景的399次学生Bootstrap仅用于诊断，不能提供现实教室层因果显著性。冲击场景只比较点估计；真实数据与聚类推断未验证。
