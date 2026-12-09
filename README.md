# 《鉴仙录：诡道百世》

> **铜镜表里双视界 × 九宫八卦拓扑构筑 × 家族百世传承** — 商业级精品修仙闯关游戏 (`v1.0.0`)

- **在线试玩**：[GitHub Pages](https://pan-yee.github.io/ai-game-xiuxian/) · [Cloudflare Pages](https://ai-game-xiuxian.pages.dev/) · [itch.io](https://pan-yee.itch.io/jianxianlu-mirror-of-hundred-generations) · [Netlify](https://xiuxian-panyee.netlify.app/)
- **发行下载**：[GitHub Release v1.0.0（含微信/抖音/小红书/TapTap/H5/CrazyGames 六端发行包）](https://github.com/pan-yee/ai-game-xiuxian/releases/tag/v1.0.0)
- **发行手册**：[全平台发布与商店资料手册](docs/RELEASE_AND_PROMOTION.md) · [海内外一键推广文案包](docs/SOCIAL_PROMO_KIT.md) · [10 天内容日历](docs/TEN_POST_CONTENT_CALENDAR.md) · [更新日志](CHANGELOG.md)

![鉴仙录主视觉](./og-cover.jpg)

## 核心卖点

1. **铜镜照妖 · 表里双视界实时透视（60fps Canvas 遮罩 + 0.15s 双音轨无缝 Crossfade）**
   - 表界为宋风青绿描金工笔仙侠，里界为中式朱砂剪纸民俗克苏鲁。
   - 拖动圆形【鉴天铜镜】扫过强敌与诡异灵物，触发顿帧（Hitstop）、震屏、朱砂波纹与古琴/傩戏二胡实时切换，照穿本关全部疑点即可永久 `+30%` 增伤并解锁专属 **【高能破局绝技】**。
2. **九宫八卦衍道盘 · 空间拓扑与五行生克**
   - 18 件手绘商业法器（灵石源 / 阵纹枢 / 法器核 / 诡道禁物），支持点击旋转 90° 朝向、拖拽换位、实时 SVG 流动灵脉可视化与一键 **【镜灵推演】**。
   - 五行相生（`×1.5`）、同气（`×1.25`）、相克（`×0.75`）、中宫镜枢觉醒（`×2.05`）与心素异化平方增伤（最高 `+150%`）构成高策略深度构筑闭环。
3. **五世十五关 + 仙门高利贷「人死债消」 + 《百年世家史记》**
   - 第一世凡骨开荒 → 第二世坊市诡局 → 第三世宗门夺舍 → 第四世紫霄雷劫 → 第五世鉴仙证道（通关解锁无尽百世模式）。
   - 支持在阴阳鬼市用铜镜验真打假、老祖临终狂贷坐化触发 **「人死债消」** 并弹出仙盟风控快讯，通关一键导出高清 PNG 战报长图《百年世家史记》。

## 快速开发、测试与全平台构建

```bash
npm install
npm run dev           # 本地开发预览 (http://127.0.0.1:5173)
npm run build         # TypeScript 严格校验 + Vite 生产打包 (dist/)
npm run build:all     # 一键构建微信/抖音/小红书(主包1.82MB≤4MB+音频分包)/TapTap/H5/CrazyGames 六端发行包与ZIP
npm test              # 运行 10 项引擎与跨端打包自动化测试
npm run verify:levels # 五世十五关全自动平衡性与可通关性验算 (9/9)
```
