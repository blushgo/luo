# 罗的织造 · 开发规范

本仓库的所有开发任务都必须遵循 Game Studio 的 Three.js Skill（`game-studio:three-webgl-game`）。
开始开发前，先阅读该 Skill 的 `SKILL.md`。设计、实现和验证时，逐项核对与本次改动相关的规则。

## 在本项目中的应用

- 使用原生 Three.js、TypeScript 和 Vite。织造规则、仿真状态和纱线受力计算放在 `src/core/`，保持独立于 Three.js。
- 在 `src/render/` 中将仿真结果绘制成场景。相机控制集中在 `src/render/camera.ts`，界面控件和标签使用 `src/ui/` 中的 DOM 组件。
- 织机和纱线沿用程序化建模，纱线松弛沿用专用算法。引入外部模型时优先使用 GLB/glTF 2.0，新增通用三维碰撞响应时优先使用 Rapier。
- 修改渲染流程时，验证窗口缩放、WebGL 上下文丢失与恢复，并检查帧耗时和绘制调用次数。
