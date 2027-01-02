# 🎲 拍卖大亨：盲盒博弈

一款策略拍卖游戏：**盲盒估值 + 线索收集 + 心理博弈 + 提前抢拍 + 超额分红**。

React 18 + TypeScript（strict）+ Vite 纯前端，零外部资源（图形为 CSS / SVG，音效为 Web Audio 实时合成）；支持网页端、安卓横屏 APK 与 Supabase 四人实时联机。

> 🌐 在线游玩：**https://game.tutw.cn**
> 📱 安卓下载：[国内镜像](https://game.tutw.cn/downloads/auction-tycoon-android.apk) · [CNB 直链](https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/downloads/auction-tycoon-android.apk) · [GitHub Releases](https://github.com/ckaorceu/auction-tycoon/releases/latest)

---

## ✨ 功能特性

### 核心玩法
- **盲盒估值**：7 列 × 6 行网格随机铺放约 9–14 件官方图鉴藏品（355 件，C / B / A / S / Z 品质、6 大品类、真实占格），线索越多估值区间越窄。
- **27 类线索**：品类、品质、轮廓位置、单品价值、总占格数、单格均价等；个人线索 3 选 1（付费）、公共线索每回合 1 条免费全员可见、珍贵线索 40 秒限时竞价（正文仅得标者可见）。
- **四回合博弈**：依次为个人线索（45s）→ 公共线索（25s）→ 珍贵线索（40s）→ 最终拍卖（30s）；第 2 回合起可付费**提前抢拍**（附赠个人线索并以起拍价自动参拍）。
- **最终拍卖**：每人 5 次出价机会，倒计时结束最高有效报价者得标；未得标者按规则平分超额分红，无人出价则流拍。
- **AI 对手**：南宫型 / 卡芙卡型 / 保守型 / 收藏家型四种性格，决策只基于公开信息与自己买到的线索，不作弊。

### 场次与赛季
- **三档场次**（新贵场需赛季累计硬币 ≥ 50 万解锁；富豪场需赛季累计硬币 ≥ 150 万且本赛季完成 2 局新贵场）：

| 场次 | 入场费 | 线索价（寻常 / 稀有 / 珍稀） | AI 强度 |
| --- | --- | --- | --- |
| 大众场 | 免费 | 1 / 2 / 3 万 | 0.82 |
| 新贵场 | 20 万 | 2 / 4 / 5 万 | 1.00 |
| 富豪场 | 50 万 | 4 / 7 / 12 万 | 1.15 |

  AI 场次保底资金 = 300 万 + 该场次解锁所需累计（新贵场 350 万 / 富豪场 450 万），与刚解锁的玩家处在同一起跑线；玩家另有 150 万破产保护下限。解锁条件按本周赛季累计计算，每周一随新赛季重置。

- **时间制周赛季**：每周一 00:00（本地时间）结算上一周并开启新一周，赛季内不限对局数；与 4 位 AI 均衡轮换（每局出场 3 位）同场竞技，按累计净收益排名，结算页含逐局走势与跨赛季荣誉。
- **硬币累积排行榜**：大厅「排行榜」随时查看本赛季累计硬币实时榜（你 + 4 位 AI，含胜场 / 参赛局数）与跨赛季历史总榜（每季结算累加累计硬币，含夺冠次数与参赛赛季）；重置存档清空历史总榜。
- **每日签到**：7 天循环共 40 万（2 / 3 / 4 / 5 / 6 / 8 / 12 万），直接计入赛季累计。
- **每日挑战**：固定日期种子，所有玩家同一局面。
- **12 个成就**与赛季排名、最高累计记录。

### 收集与成长
- **藏品图鉴**：355 件藏品按品质 / 品类 / 收录状态筛选，统计收录率与图鉴平均价值，跨赛季保留。
- **每日拍卖任务**：参与 / 买线索 / 出价 / 获胜 4 项，奖励 2 / 1.5 / 1.5 / 3 万。
- **代理人授权**：12 位官方代理人专属技能（如星见雅逐回合揭示品质、叶瞬光整类轮廓揭示、赛维里安额外揭示、薇薇安窃取对手线索等），仅赛季模式生效。
- **快捷表情**：对局内发送表情，AI 有一定概率回应。

### 联机与多端
- **四人实时联机**（Supabase）：好友房 / 公共快速匹配 / 轻联机挑战排行榜。
- **防泄密与防作弊**：服务端权威规则核（`mp-room` Edge Function）+ 每玩家白名单投影，未购买线索与他人手牌不外泄；挑战成绩由服务端确定性重放校验，排行榜显示前 50 名与个人全量名次。
- **多端存档**：自动存档 + 3 个手动槽位 + JSON 导出 / 导入。
- **网页版推荐安卓版**：网页端大厅展示「推荐下载安卓版」横幅与底部「安卓版」入口，安卓手机浏览器首次访问自动推荐一次；弹窗展示版本 / 体积 / SHA-256 与站点 / CNB / GitHub 三下载源（原生 App 内不显示）。
- **上帝模式**（仅单机赛季 / 每日挑战）：设置内开关，全知盲盒 + 硬币显示 ∞ + 参考估值锁定真实总价值；联机房间与挑战榜不生效。

---

## 📦 下载安装

### 网页版
直接打开 **https://game.tutw.cn**。桌面宽屏、平板、手机竖屏与横屏均有自适应布局。

### 安卓版（Capacitor 7 封装）
- [国内镜像](https://game.tutw.cn/downloads/auction-tycoon-android.apk)
- [CNB 仓库直链](https://cnb.cool/ckaorceu/paimaigame/-/git/raw/main/public/downloads/auction-tycoon-android.apk)
- [GitHub Releases](https://github.com/ckaorceu/auction-tycoon/releases/latest)（资产名 `auction-tycoon-android.apk`）

包名 `com.ckaorceu.auctiontycoon`，最低 Android 7.0（API 24）。系统级横屏锁定、沉浸式全屏、返回键优先关闭弹窗；应用内检查更新（清单 `https://game.tutw.cn/version.json`，下载源顺序 CNB → 站点镜像 → GitHub，下载后校验 SHA-256）。所有渠道沿用同一 `debug.keystore` 签名，可直接覆盖安装并保留进度。

### 更新清单
`public/version.json` 随站点部署：`https://game.tutw.cn/version.json`，字段为 `versionName / versionCode / minSdk / apkUrl / apkSiteUrl / apkMirrorUrl / sha256 / size / notes`。

---

## 🕹 玩法速览

一局 4 回合、4 名玩家（1 位真人 + 3 位 AI）：

1. **个人线索**：从 3 张候选中付费购买（每回合通常限购 1 张）；买下后才可见完整线索正文，他人只看到品级。
2. **公共线索**：每回合 1 条免费线索，全员可见。
3. **珍贵线索**：公开品级与类型，40 秒限时竞价；仅最后得标者可见线索正文。
4. **提前抢拍**：第 2 回合起可付费直接抢拍本盒（附赠个人线索 + 以起拍价自动参拍），并提前进入最终拍卖。
5. **最终拍卖**：30 秒自由出价，每人 5 次机会；结束时最高有效报价者得标，未得标者获得分红；无人出价则流拍。
6. **揭晓与结算**：展示盲盒真实总价值、各藏品、费用明细、净收益与累计排名。

更多细节见游戏内「玩法说明」弹窗。

---

## 🛠 技术架构

- **前端**：React 18、TypeScript（strict）、Vite、Zustand、Framer Motion
- **规则引擎**：`src/engine/` 纯函数（盲盒铺格、线索、估值、拍卖、AI、赛季、图鉴、任务、代理人技能），所有随机由 `(seed, 标签)` 派生 mulberry32，可复现
- **后端**：Supabase（Postgres + RLS + `mp-room` Edge Function，Deno 复用同一引擎）
- **安卓**：Capacitor 7 + Android SDK 35（自定义 Capacitor 插件：沉浸式全屏、应用内更新）
- **部署**：Vercel 托管网页；GitHub Actions 跑 CI 与 Android APK 自动构建发布

---

## 🚀 本地运行

```bash
npm install          # 安装依赖
npm run dev          # 启动开发服务器（http://localhost:5173）
npm test             # Vitest 测试（28 个文件 / 201 条）
npm run build        # tsc --noEmit && vite build → dist/
npm run preview      # 预览生产构建
```

> 若 npm 镜像源出现 `EALLOWREMOTE`，请使用 `npm install --registry=https://registry.npmjs.org`。

纯静态前端，无 Supabase 环境变量时，联机入口自动使用本地多标签演示模式（基于 localStorage + Web Locks，同浏览器多标签即可模拟多人房间）。

---

## 🧪 测试

`npm test` 共 28 个测试文件、211 条用例，覆盖估值模型、线索抽取、AI 决策、赛季与存档状态机、图鉴 / 任务 / 代理人技能、联机随机数安全与排行榜名次、应用内更新器；另有 `tsc --noEmit` 与生产构建校验。

---

## 📁 目录结构

```
auction-tycoon/
├── src/
│   ├── engine/        # 纯函数规则引擎（估值 / 线索 / 盲盒 / 拍卖 / AI / 赛季 / 图鉴 / 任务 / 代理人）
│   ├── store/         # Zustand 状态机、localStorage 存档读写与字段归一化
│   ├── online/        # 联机房间、快速匹配、轻联机挑战（Supabase / 本地多标签演示）
│   ├── components/    # 大厅、对局三舱、弹窗与结算界面
│   ├── styles/        # 工业卡匣风界面、响应式布局与动效
│   ├── hooks/         # 倒计时、快捷键、紧凑横屏 / 窄屏自适应
│   ├── audio/         # Web Audio 实时合成音效
│   └── data/          # 355 件官方图鉴物资
├── public/            # version.json、downloads/（站点镜像安装包）
├── supabase/          # 数据库迁移与 mp-room Edge Function
├── android/           # Capacitor 7 安卓工程（横屏锁定、沉浸式、应用内更新）
├── scripts/           # 联机部署与 Edge 构建脚本
└── .github/workflows/ # CI 与 Android APK 自动构建发布
```

---

## 🔧 安卓构建与发布

```bash
# 本地构建（需 JDK 21 + Android SDK 35）
npm run cap:sync
cd android && ./gradlew assembleDebug

# GitHub Actions 自动发布
git tag android-v2.1.13
git push github android-v2.1.13
```

- 工作流 `.github/workflows/android-apk.yml`：`workflow_dispatch` 手动触发（测试 + 构建 + 上传 artifact），或推送 `android-v*` 标签自动构建测试并把 APK 发布到对应 Release（同时同步旧的固定下载 Release）。
- 自动构建通过仓库 Secret `ANDROID_KEYSTORE_BASE64` 恢复同一 debug 签名；构建前移走 `public/downloads` 避免 APK 套娃；构建后校验证书指纹与版本。
- 版本更新日志见 [CHANGELOG.md](./CHANGELOG.md)。

---

## 🎮 参考

- 绝区零「拍卖大亨」官方教程：<https://zzz.gachabase.net/tutorials/other-tutorials/9997903/auction-target/release?lang=chs&lang=en>
- 全部图形与音效为原创 CSS / SVG / Web Audio 生成，未使用第三方角色或美术资源。
