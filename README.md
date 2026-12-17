# ExeForge

ExeForge 是一个 Windows 桌面工具:帮助开发者把 **自己的 Electron 项目** 一键打包成
**Windows 完整版安装包(NSIS setup.exe)** 和 **便携版(portable 单文件 exe)**,
全程图形界面,无需手写 electron-builder 配置。

- 技术栈:Electron + Vite(electron-vite)+ TypeScript,渲染层原生 HTML/CSS/JS(无框架)
- 仅面向 Windows(10/11),不考虑 macOS / Linux
- 工具自身也用 electron-builder 打包分发(见下文)

## 核心特性

1. **项目导入与环境检测** —— 解析目标项目 package.json(name/version/scripts/dependencies),
   检测 electron 依赖(dependencies 或 devDependencies 任一即可;两处都没有时黄条警告,
   可"仍然继续")并显示检测到的 Electron 版本;检测系统 Node.js / npm;
   检测 electron-builder(优先目标项目 devDependencies),缺失时提供一键安装
   (`npm i -D electron-builder`,以 ^ 主版本锁定)。
2. **打包配置表单(从 package.json 预填)** —— 应用名称、appId、版本号、作者、
   图标(256×256 以上 PNG,electron-builder 自动转换)、产物类型下拉框
   (完整版+便携版【默认】/ 仅完整版 / 仅便携版)、自动 npm install、自动 build 脚本、
   国内镜像加速(ELECTRON_MIRROR / ELECTRON_BUILDER_BINARIES_MIRROR,默认开)三个开关。
3. **保存位置确认(必经步骤,不可跳过)** —— 输出目录必填,未选时"开始打包"置灰;
   默认 `<项目目录>\release`,可浏览更改;点击"开始打包"先弹确认框,
   按所选产物类型列出将要生成的文件(如 `exeforge-demo-1.2.3-Setup.exe / …-portable.exe`),
   提供"更改位置 / 确认开始"。
4. **配置生成,不碰用户项目** —— 生成独立的 `electron-builder.yml` **写到输出目录**,
   经 `--config` 传入,绝不写入用户项目的 package.json:
   win.target 只含 nsis/portable(x64,无 mac/linux)、两类产物分别命名
   `${productName}-${version}-Setup.${ext}` / `${productName}-${version}-portable.${ext}`、
   asar、NSIS 中文界面 + 可选安装路径 + 桌面/开始菜单快捷方式、files 排除测试/文档/IDE 配置。
5. **执行打包** —— 子进程链:npm install(可选)→ build 脚本(可选)→
   `electron-builder --config <yml> --win`;实时日志(stdout/stderr 区分着色、ANSI
   渲染、自动滚动);显示当前阶段;取消用 `taskkill /T /F` 结束整棵进程树;
   全程禁用"开始打包"防重复。
6. **结果与错误映射** —— 成功后列出产物(文件名/大小/完整路径)+ "打开文件夹";
   失败按明确特征映射(网络超时→建议开镜像;gyp→建议 electron-rebuild;
   build 脚本失败→先手动跑通 npm run build;缺 electron-builder→一键安装;
   electron 误放 dependencies→提示移到 devDependencies),并附日志尾部供排查。
7. **体验细节** —— 记住最近项目(≤8 个)、上次表单配置(含产物类型)与每项目上次输出目录;
   执行中禁用打包按钮;常驻安全提示:npm install 会执行项目中的 postinstall 脚本,
   请只对信任的项目使用;深色界面,适配 Windows 10/11。

## 目录结构

```
ExeForge/
├─ package.json               # 工具自身依赖与 scripts
├─ electron.vite.config.ts    # electron-vite 构建配置(main/preload/renderer)
├─ tsconfig.json
├─ electron-builder.yml       # 仅用于打包 ExeForge 自身分发
├─ build/icon.png             # 工具图标(scripts/gen-icon.mjs 生成)
├─ scripts/
│  ├─ gen-icon.mjs            # 零依赖生成 512×512 PNG 图标
│  ├─ drive.mjs               # 验收自动化驱动(CDP),不影响正常使用
│  ├─ cdp-client.mjs          # CDP 辅助模块(验收用)
│  └─ mk-junctions.cjs        # 为错误映射测试夹具创建 electron-builder junction
├─ src/
│  ├─ main/                   # 主进程
│  │  ├─ index.ts             # 窗口/生命周期/退出时清理进程树
│  │  ├─ ipc.ts               # 全部 IPC 通道注册
│  │  ├─ project.ts           # package.json 解析与 electron 检测
│  │  ├─ envcheck.ts          # 系统 Node/npm 版本检测
│  │  ├─ installer.ts         # 一键安装 electron-builder
│  │  ├─ ymlgen.ts            # electron-builder.yml 生成 + 预期产物名
│  │  ├─ runner.ts            # 阶段进程链/日志流/取消/产物扫描
│  │  ├─ errors.ts            # 错误特征映射
│  │  ├─ store.ts             # 最近项目/配置持久化(userData/config.json)
│  │  ├─ pngsize.ts           # PNG 头解析,校验图标 ≥256×256
│  │  └─ sysproc.ts           # 系统 node 定位 + 安全 spawn 封装 + taskkill
│  ├─ preload/index.ts        # contextBridge 暴露类型化 API
│  └─ renderer/
│     ├─ index.html           # 单页布局(表单/日志/结果/确认弹窗)
│     └─ src/
│        ├─ main.ts           # UI 逻辑与状态机
│        ├─ ansi.ts           # ANSI \r 行覆盖 + SGR 16 色(DOM 渲染)
│        └─ style.css         # 深色主题
└─ demo-app/                  # 验收用最小 Electron 项目(示例/测试用例)
├─ errdemo-app/ 等 4 个夹具   # 错误映射实测用(build 失败 / gyp / network / 缺 builder)
├─ acceptance-evidence/       # 验收实测产物存档(三种模式各一份)
```

## 实测结果(2026-12-17,Windows 11 · Node 24.12.0 · npm 11.6.2 · electron-builder 26.18.0)

| 验收项 | 结果 |
| --- | --- |
| 最小 demo 完整流程(导入→检测→配置→输出目录确认→打包) | ✅ 通过 |
| 默认模式:同时生成 Setup.exe(115.7 MB)与 portable.exe(105.3 MB) | ✅ 通过 |
| Setup.exe 安装(中文安装界面、可选安装路径、桌面快捷方式)、安装后启动 | ✅ 通过 |
| portable.exe 直接运行(临时目录解压后启动) | ✅ 通过 |
| 卸载(Uninstall exe,静默卸载干净) | ✅ 通过 |
| 仅完整版:只生成 Setup.exe(带自定义 512×512 PNG 图标) | ✅ 通过 |
| 仅便携版:只生成 portable.exe(窗口/任务栏图标生效) | ✅ 通过 |
| 一键安装 electron-builder(^26.18.0 写入 devDependencies) | ✅ 通过 |
| 取消打包(taskkill /T /F,取消后 0 个残留子进程) | ✅ 通过 |
| 错误映射 a:网络超时(ETIMEDOUT)→ 建议开启镜像加速 | ✅ 通过(夹具模拟) |
| 错误映射 b:gyp 编译失败 → 建议 electron-rebuild | ✅ 通过(夹具模拟) |
| 错误映射 c:build 脚本失败 → 先手动跑通 npm run build | ✅ 通过 |
| 错误映射 d:缺 electron-builder → 引导一键安装 | ✅ 通过 |
| 未修改用户项目文件(配置只写入输出目录 yml) | ✅ 通过 |
| 工具自身打包(npm run dist → Setup + portable) | ✅ 通过(见下方说明) |
| 错误映射 e(electron 误放 dependencies) | ✅ 实测到该报错后补映射,未重测 |
| 真实断网环境下的网络错误 | ⚠ 未经验证(用特征注入的夹具验证映射逻辑) |
| 真实原生模块(node-gyp)项目 | ⚠ 未经验证(同上) |


## 开发运行

前置要求:Windows 10/11,Node.js ≥ 18(建议 20+,实测使用 24.12.0),npm ≥ 9。

```powershell
# 1. 安装依赖(Electron 二进制下载较慢,国内可先设镜像)
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install

# 2. 开发模式(带 HMR)
npm run dev

# 3. 构建产物 + 启动已构建版本
npm run build
npm start
```

## 把 ExeForge 自身打包成 Windows exe

```powershell
# 国内网络建议带上镜像(与工具给用户项目注入的一致);企业代理拦截 TLS 时加 NODE_OPTIONS
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:NODE_OPTIONS="--use-system-ca"
npm run dist
```

产物输出到 `release/`(实测:ExeForge-1.0.0-Setup.exe 115.8 MB + ExeForge-1.0.0-portable.exe 105.3 MB,便携版启动验证通过):
- `ExeForge-<版本>-Setup.exe`(NSIS 安装包,支持选路径/桌面快捷方式/卸载)
- `ExeForge-<版本>-portable.exe`(便携版,免安装直接运行)

> 实测注意:本机若存在 TLS 证书拦截(报 `unable to verify the first certificate`),
> 按提示追加 `NODE_OPTIONS=--use-system-ca` 即可;另外 electron 包的 postinstall 若被
> 跳过导致 `node_modules/electron/dist` 缺失,设置镜像后重装或手动解压 electron zip
> 到 `node_modules/electron/dist` 并写 `path.txt`(内容 `electron.exe`)。

## 打包你自己的 Electron 项目

1. 启动 ExeForge → "选择项目目录"选中你的项目根目录(含 package.json)。
2. 确认环境检测结果(若缺 electron-builder,点击"一键安装")。
3. 核对表单(已按 package.json 预填),选择产物类型与开关,按需选 256×256 以上 PNG 图标。
4. 确认输出目录(默认 `<项目>\release`),点"开始打包" → 弹窗确认 → "确认开始"。
5. 完成后在结果面板查看产物大小与路径,可一键打开文件夹。

## 已知限制

- **便携版首次启动较慢**:portable 启动时会解压到临时目录再运行,比安装版慢,
  这是 electron-builder portable 的固有行为,不是 bug(实测确认此行为存在)。
- **files 排除策略偏保守**:工具无法假定用户项目的运行时入口位置,因此不排除
  `src/**` 等源码目录(仅排除测试/文档/IDE 配置/输出目录等),产物体积可能偏大;
  若项目里残留了大型压缩包,它们会被打进安装包。
- **错误映射 a/b 为特征匹配**:网络与 gyp 两类错误按日志特征识别,极端情况下
  可能落到通用分支(此时仍展示完整日志尾部供排查)。
- **代码签名**:未配置证书,产物无签名(工具日志会提示 signing skipped)。
- **多语言界面**:工具自身仅中文界面;NSIS 安装器语言当前固定为简体中文。
- **自动更新**:未内置(可后续接 electron-updater,Setup 版天然适配)。
- **平台**:仅 Windows;不支持 macOS / Linux 产物。

## 后续扩展方向

- 代码签名:表单增加证书(PFX/文件+密码)字段,注入 CSC_LINK / CSC_KEY_PASSWORD。
- 多语言界面:渲染层抽 i18n 字典,NSIS 按需追加 language 列表。
- 自动更新:集成 electron-updater,利用已生成的 blockmap/latest.yml 做差量更新。
- 更多目标:msi、appx、zip 等 win target;arm64 架构支持。
- files 高级选项:让用户自定义额外排除/包含规则。
- 错误映射扩展:按 electron-builder 的错误码做更细的分类与中文文档链接。
