# 设计画布生成器

生成「太悦印坊 · 页面设计稿」画布的源码（[在线画布](https://claude.ai/artifact/1wwxFq2GzT5ZK17a7zFrDt)）。

- `gen.py`：V1.0 页面、组件库（立体按钮、卡片、状态标签、吉祥物「小印」、印章预览）与交互动效库。
- `gen_v11.py`：V1.1 零学习成本版，按 `docs/12-UX-AUDIT.md` 重做全部页面。
- `gen_v12.py`：V1.2（当前），在 V1.1 基础上改为「玩具把手（必选）+ 印章底座（可选）」结构，见 `docs/13-PRODUCT-STRUCTURE.md`。

```bash
python3 gen_v12.py /tmp/canvas   # 输出 /tmp/canvas/project/*.dc.html 与 canvas.json
```

这里的 CSS 令牌与动效参数就是 `docs/02-UX-FLOWS.md` §1 的实现参考，开发 `packages/ui` 时以文档为准。
