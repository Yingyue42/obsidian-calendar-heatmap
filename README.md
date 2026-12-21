# calendar+

一款极简、轻量、全中文的 Obsidian 日历与 GitHub 风格笔记创建热力图插件。

## 功能特点

- **全中文界面**：日历视图、星期、月份、热力图与设置页均为中文。
- **日历侧边栏视图**：
  - 突出显示当天日期，支持快捷切换上月、下月与「今天」。
  - 日期下方指示点：实心点 `•` 表示当天已有日记，空心点 `◦` 表示日记中存在未完成任务（`- [ ]`）。
  - 自动读取 Obsidian 核心「日记」插件的文件夹、日期格式与模板配置（未启用时默认根目录 + `YYYY-MM-DD`）。
  - 支持左键打开/直建日记、`Ctrl/Cmd + 点击` 或中键在新标签页打开、悬停预览、右键菜单删除日记。
- **GitHub 风格热力图代码块**：
  - 统计全库 `.md` 笔记创建数量，优先读取笔记 Frontmatter 的创建日期属性（默认 `created`），缺失时自动回退至文件创建时间。
  - 自动适配 Obsidian 浅色与深色主题的 GitHub 5 级绿阶配色。
  - 悬停显示日期与新建篇数，点击有记录的格子弹出当天新建笔记列表并支持一键跳转。
- **极致精简与高性能**：
  - 不注册任何命令或快捷键，无多余配置项，零外部运行时依赖，启动时间极短，支持桌面端与移动端。

## 热力图用法

在任意 `.md` 笔记中插入 `heatmap` 代码块：

1. **展示最近一年滚动热力图**（留空；手机端默认展示最近 6 个月，可在设置中调整为 3 个月 / 6 个月 / 1 年）：

````markdown
```heatmap
```
````

2. **展示指定自然年热力图**（仅填写四位年份）：

````markdown
```heatmap
2026
```
````

## 安装方式

### 方式一：通过 BRAT 安装（推荐）

1. 在 Obsidian 中安装并启用社区插件 **BRAT**。
2. 在 BRAT 设置中点击 **Add Beta plugin**，输入本仓库地址：`https://github.com/Yingyue42/obsidian-calendar-heatmap`。
3. 启用 **calendar+** 即可。

### 方式二：手动安装

1. 前往 [Releases](https://github.com/Yingyue42/obsidian-calendar-heatmap/releases) 下载最新版本的 `main.js`、`manifest.json` 和 `styles.css`。
2. 在你的笔记库目录下创建 `.obsidian/plugins/obsidian-calendar-heatmap/` 文件夹，并将上述 3 个文件放入其中。
3. 在 Obsidian 设置 → 第三方插件 中刷新并启用 **calendar+**。

## 本地开发与发版

```bash
npm install
npm run dev     # 开发模式监听构建
npm run build   # 类型检查并生成压缩版 main.js
```

发布新版本时：

```bash
npm version patch   # 或 minor / major，自动同步 manifest.json 与 versions.json
git push --follow-tags
```

推送标签后，GitHub Actions 会自动构建并发布包含 `main.js`、`manifest.json`、`styles.css` 的 Release。

## 开源协议

[AGPL-3.0-only](LICENSE)

Copyright (c) 2026 Yingyue42
