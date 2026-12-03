# 《鉴仙录：诡道百世》全平台发布与商店资料手册 (`v1.0.0`)

> 参照《喵塔叠叠乐》与《千万别倒！》9 端全平台商业发行体系构建：完整集成五世十五关自动化平衡校验、微信/抖音/小红书 4MB 主包预算与音频分包、微信二级深度加固与 CI 上传、CrazyGames SDK v3 零子目录扁平直传包，以及 OhMyGame Studio `game_use` 试玩桥接。  
> 在线试玩：**[GitHub Pages](https://pan-yee.github.io/ai-game-xiuxian/)** · **[Netlify](https://xiuxian-panyee.netlify.app/)** · **[Cloudflare Pages](https://ai-game-xiuxian.pages.dev/)**  
> 仓库与发行包：**[GitHub Repository](https://github.com/pan-yee/ai-game-xiuxian)** · **[GitHub Release v1.0.0](https://github.com/pan-yee/ai-game-xiuxian/releases/tag/v1.0.0)** · **[更新日志](../CHANGELOG.md)**  
> 配套宣发文档：**[海内外一键推广文案包](SOCIAL_PROMO_KIT.md)** · **[10 天全平台内容日历](TEN_POST_CONTENT_CALENDAR.md)**

---

## 1. 全平台发布总览（9 端矩阵）

| 平台 | 产物 / 标识 | 体积 | 当前状态 | 交付 / 上架方式 |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Pages** | `origin/gh-pages` (`dist/`) | 21.8 MB（核心 JS 49.9 KB gzip） | **已部署上线** | https://pan-yee.github.io/ai-game-xiuxian/ （含 OpenGraph/SEO 与 10 个仓库 Topics） |
| **Netlify** | `xiuxian-panyee` (`9fbcb07b-c3bc-46b1-be03-4e6cf7ae175a`) | 21.8 MB | **已部署上线** | https://xiuxian-panyee.netlify.app/ （如需对外公开访问请在 Netlify 控制台关闭团队 SSO 登录限制） |
| **Cloudflare Pages** | `ai-game-xiuxian` | 21.8 MB | **已部署 / 边缘分发** | https://ai-game-xiuxian.pages.dev/ （全球 CDN 边缘容灾） |
| **微信小游戏** | `minigame/` + `release/wechat-minigame-1.0.0.zip` | **主包 1.82 MB / 4.00 MB**（含音频分包总计 13.96 MB） | **打包 + 预算校验通过（含深度加固配置）** | 微信开发者工具导入 `minigame/`，或在 `minigame/project.config.json` 填写真实 `appid` 后执行 `npm run upload:wechat` |
| **抖音小游戏** | `douyin-minigame/` + `release/douyin-minigame-1.0.0.zip` | **主包 1.82 MB / 4.00 MB**（含音频分包总计 13.96 MB） | **打包校验通过（含 `tt` 自动录屏分享）** | 字节开发者工具导入 `douyin-minigame/` 或上传 ZIP |
| **小红书小游戏** | `dist-platforms/xiaohongshu/` + `release/xiaohongshu-minigame-1.0.0.zip` | **主包 1.82 MB / 4.00 MB**（含音频分包总计 13.96 MB） | **打包校验通过** | 配置 `XHS_APPID`/`XHS_UPLOAD_TOKEN` 后执行 `npm run upload:xiaohongshu` |
| **TapTap 小游戏** | `release/taptap-h5/` + `release/taptap-h5-1.0.0.zip` | **21.49 MB** | **包体 + 1080p 横幅 + 512 图标 + 0 风险资料就绪** | TapTap 开发者后台上传 `taptap-h5-1.0.0.zip` 及 `release/promo/` 素材，见下文 0 风险合规文案 |
| **itch.io / Game Jolt / Poki** | `release/web-h5/` + `release/jianxianlu-h5-1.0.0.zip` | **21.49 MB** | **标准 H5 发行包 + 封面 + 5 张实机图就绪** | 直接上传 `jianxianlu-h5-1.0.0.zip`（推荐内嵌分辨率 `1280×720` 支持全屏与移动端自适应） |
| **CrazyGames** | `release/crazygames-h5/` + `release/crazygames-h5-1.0.0.zip` | **21.48 MB**（零子目录扁平包） | **已集成 SDK v3 + 扁平化校验通过 + 三比例封面就绪** | 直接上传 `crazygames-h5-1.0.0.zip` 至 CrazyGames Developer Portal 跑 QA，并上传 `cg-landscape-16x9.jpg` / `cg-portrait-2x3.jpg` / `cg-square-1x1.jpg` |

---

## 2. 一键构建、测试与上传命令

```powershell
# 1. 一键构建全部 6 端发行包与 ZIP（自动校验小游戏主包 ≤ 4MB、音频分包与 CrazyGames 扁平结构）
npm run build:all

# 2. 运行全部 10 项引擎与跨端自动化测试
npm test

# 3. 运行五世十五关自动化平衡与可通关性验算（3 大命格 × 3 组种子 9/9 验证）
npm run verify:levels

# 4. 本地试玩服 (http://127.0.0.1:4173)
npm start

# 5. 微信小游戏 CI 上传（需先替换 minigame/project.config.json 中的真实 appid）
$env:WECHAT_UPLOAD_KEY = "你的私密路径\private.<appid>.key"
npm run upload:wechat

# 6. 微信小游戏二级深度加固
$env:WECHAT_FORTIFY_SECRET = "你的私密路径\id_rsa.conf"
npm run fortify:wechat

# 7. 小红书小游戏 CLI 上传
$env:XHS_APPID = "你的小红书AppID"
$env:XHS_UPLOAD_TOKEN = "你的小红书Token"
npm run upload:xiaohongshu
```

---

## 3. 商店标准资料库（国内过审零风险 / 海外高 CTR ASO）

### 国内平台（微信小游戏 / TapTap / 抖音 / 小红书）
- **推荐过审名称**：`鉴仙录：诡道百世`（短名：`鉴仙录`）
- **一句话简介（≤30 字）**：`拖动铜镜照穿仙门妖魔真身！九宫八卦拓扑修仙闯关`
- **推荐类目**：`策略肉鸽` / `卡牌构筑` / `国风修仙`
- **推荐标签**：`国风修仙`、`中式民俗`、`肉鸽构筑`、`策略闯关`、`单机独立`、`不逼氪`
- **完整游戏简介**：
  > 《鉴仙录：诡道百世》是一款融合「铜镜表里双视界」与「九宫八卦空间构筑」的国风修仙策略闯关游戏：
  > - **铜镜照妖·表里双视界**：画面常态呈现宋风青绿工笔仙界，拖动圆形「鉴天铜镜」扫过仙师与灵宝，镜中立刻显出中式民俗克苏鲁真身（古琴配乐 0.15s 无缝淡入傩戏二胡），照穿本关疑点即解锁专属高能破局绝技！
  > - **九宫八卦衍道盘**：18 枚手绘商业法器自由摆位与旋转 90° 朝向，串联灵石源、阵纹枢、法器核与诡道禁物，触发五行相生（×1.5）与心素异化平方增伤，低境界亦可越阶反杀！
  > - **五世十五关 & 仙门金融博弈**：每一世族人皆有寿元极限，坐化时将永久家族道果铭刻入镜荫蔽后世；更可在阴阳鬼市用铜镜验真打假，甚至让临终老祖狂借仙盟高利贷后坐化触发「人死债消」，通关自动生成可分享的《百年世家史记》高清长图！
- **开发者的话（TapTap 智能预审 0 风险模板）**：
  > 大家好，我是《鉴仙录：诡道百世》的独立开发者。创作本作的初衷，是想打破传统修仙游戏“挂机堆数值”的疲惫感，把古典青绿仙侠与中式民俗志怪的视觉反差做成真正可交互的“铜镜照妖”玩法，再搭配九宫八卦旋转连线的空间构筑策略。本作绝不售卖任何局内数值，全部五世十五关与无尽百世模式皆靠策略摆阵与识破诡局通关。后续版本我会持续扩充法器流派、奇遇剧本与视听细节，愿这面鉴天古镜能带给你一段酣畅淋漓的修仙策略体验！

### 海外平台（itch.io / Game Jolt / CrazyGames / Poki）
- **Title**: `Jianxianlu: Mirror of Hundred Generations`
- **Short Tagline**: `Drag a Bronze Mirror to expose eldritch immortals, wire a 3×3 Bagua circuit & shepherd a mortal clan across 5 generations!`
- **Tags (10)**: `roguelite`, `deckbuilder`, `strategy`, `folk-horror`, `chinese`, `xianxia`, `puzzle`, `html5`, `singleplayer`, `indie`

---

## 4. 商店宣发图包清单 (`release/promo/`)

1. `og-cover.jpg`（`1200×630`）：GitHub Pages OpenGraph / Game Jolt / 微信分享横版主封面
2. `itch-cover.jpg`（`630×500`）：itch.io 标准封面
3. `icon-512.png`（`512×512`）：微信 / 抖音 / 小红书 / TapTap 方形应用图标
4. `xhs-cover.jpg`（`900×1200`）：小红书 3:4 竖版图文主封面
5. `taptap-banner-1920x1080.jpg`（`1920×1080`）：TapTap 商店头图横幅
6. `cg-landscape-16x9.jpg` / `cg-portrait-2x3.jpg` / `cg-square-1x1.jpg`：CrazyGames 全部三比例商店封面
7. `screenshots/01-title.png` ~ `05-chronicle-scroll-splus.png`：5 张高清实机验收截图
