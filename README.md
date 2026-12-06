# 星辉远征 (Stellar Expedition)

一款浏览器打开就能玩的放置卡牌 RPG：5v5 自动战斗、WebSocket 联机 PK 房间与匹配、42 位英雄养成（升星/进阶/装备/专属魂器）、无限关卡推图、每周世界 BOSS、好友系统、世界聊天、实时排行榜。

线上地址：https://game.shiguanggift.icu

## 技术栈

- Node.js + ws（服务端权威的种子化战斗模拟，防作弊复算）
- 原生 JS/CSS 前端（无框架），Canvas 战斗动画
- 账号系统（scrypt 哈希、恢复码、云存档）、GM 后台

## 运行

```bash
npm install
node server.js
```

## 目录

- `server.js` — 游戏服务器（战斗模拟、账号、社交、排行榜）
- `public/` — 前端页面、样式、英雄立绘与特效素材
- `shared/` — 前后端共享的游戏数据（英雄、关卡、装备）
- `gm.html` — GM 管理面板
- `test/` — 平衡性模拟测试

全部代码与美术素材均为原创或开放许可素材。
