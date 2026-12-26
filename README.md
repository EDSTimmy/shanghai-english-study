# 沪英研习（EngStudy）

基于 **Tauri v2 (Android) + React 18 + TypeScript + Rust + SQLite** 的科学词组记忆与双语词典应用，采用 **Google Material 3 Expressive** 设计语言与 `@material/material-color-utilities` HCT 动态色彩引擎，搭载现代构成主义方案 B「语弧切分 E」自适应图标。

## 核心板块

- **科学复习**：内置 **FSRS-4.5** 遗忘曲线调度引擎，支持英→中、中→英、双向混合三种复习模式与错词回炉机制。
- **词组本**：支持多词性释义录入、筛选检索以及 A4 打印导出，便于集中梳理与纸质回顾。
- **双层词典**：内置离线高频词库 + Rust 端在线有道 / Free Dictionary 聚合查询，支持英美发音与可选 AI 语境深解。
- **设置**：支持 HCT 动态色彩引擎三风格主题（Tonal Spot / Expressive / Vibrant）、Gemini / DeepSeek / 共享桥接服务模型与思考强度选择及持久化、局域网双向同步与 JSON 备份导出。

## 架构说明

- **Android 客户端**：前端由 React 18 + TypeScript + Vite + Tailwind CSS 构建，原生能力与持久化由 Tauri v2 (Rust + SQLite 插件) 驱动，Android 端支持 Edge-to-Edge 动态状态栏。
- **共享桥接扩展（`bridge/`）**：提供与「沪数研习」共享的 `mathstudy-agy-bridge` 服务英语隔离路由扩展（`/v1/engstudy/*`），独立读写英语数据库与隔离工作区。

## 目录结构

```text
.
├── bridge/                  # 共享桥接服务的英语隔离路由扩展与测试
├── src/
│   ├── assets/              # 应用图标等静态资源
│   ├── components/          # UI 组件与 A4 导出辅助
│   ├── data/                # 内置离线词库、示例数据与规则数据
│   ├── db/                  # SQLite 数据仓储层
│   ├── engine/              # FSRS-4.5 算法与复习调度器
│   ├── pages/               # 科学复习、词组本、双层词典、设置页面
│   ├── services/            # 词典聚合与 LLM 调用服务
│   ├── tests/               # 核心逻辑单元测试（Vitest）
│   ├── theme/               # Material You HCT 动态色彩引擎
│   └── utils/               # 平台适配与返回导航工具
├── src-tauri/               # Tauri v2 Rust 后端、图标与 Android 工程
│   ├── capabilities/        # Tauri 权限配置
│   ├── gen/android/         # Android 原生工程配置与资源
│   ├── icons/               # 应用与 Android 自适应图标
│   └── src/                 # Rust 核心代码（AI 客户端、词典聚合、入口）
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

## 常用开发与测试命令

```bash
# 安装依赖
npm install

# 运行单元测试
npm run test

# TypeScript 类型检查
npx tsc --noEmit

# 构建前端产物
npm run build

# 构建 Android arm64-v8a APK
npx tauri android build --apk --target aarch64
```

## 下载与安装

前往本仓库的 [GitHub Releases](https://github.com/EDSTimmy/shanghai-english-study/releases) 页面即可下载已签名的 `arm64-v8a` APK（`shanghai-english-study-arm64.apk`），APK 仅作为 Release 资产分发，不纳入 Git 仓库历史。
