# Float Surface

从 Hi0 Computer 提取的白色悬浮表面效果。白底、白卡片，通过接触阴影、宽幅柔影和极淡边缘表达层级，不依赖彩色填充、玻璃模糊或持续动画。

![演示预览](assets/preview.png)

## 本地查看

需要 Node.js 20+，无需安装依赖或启动 Hi0 后端：

```sh
npm run dev
```

打开 http://127.0.0.1:5206 。演示页提供三档高度、圆角、阴影强度与距离调整、亮暗色切换、参数复制和 React 用法。

## 纯 CSS

复制 `src/style.css` 到自己的项目。载入后使用：

```html
<article class="float-surface" data-float-elevation="air" data-float-lift>
  <!-- 你的内容 -->
</article>
```

高度：`low` / `air` / `high`。`air` 保留 Hi0 Computer 原版阴影参数。去掉 `data-float-lift` 就不会在悬停时抬升。卡片不设置宽高、内边距和字体，由你的界面决定。

## React

尚未发布到 npm，名称也是暂定。先构建本地安装包：

```sh
npm ci --ignore-scripts
npm pack
# 再到使用方项目安装上一步生成的 tgz 文件
```

```tsx
import { FloatingSurface } from 'float-surface';
import 'float-surface/style.css';

<FloatingSurface elevation="air" radius={20} lift>
  <h2>你的内容</h2>
</FloatingSurface>
```

组件是普通 `div`，保留事件、样式和 ref；不是自动可点击的按钮。需要交互时在内部放真正的链接或按钮。默认不抬升，显式传入 `lift` 开启。主题通过 `theme` 或父容器 `data-float-theme` 指定。

减少动态效果的系统设置下会取消位移和过渡。纯 CSS 无 JavaScript 运行依赖；React 包使用 React 作为可选 peer dependency。演示字体本地加载，无追踪、CDN、后端或模型调用。

完整 API、适用范围、运行命令、许可证与来源见[英文 README](README.md)。独立开源范围仅限此目录；不包含 Hi0 本体、品牌 logo、小洛形象或任何私人数据。
