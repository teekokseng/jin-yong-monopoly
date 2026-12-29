# 金庸大富翁

晴日怀旧的武侠大富翁。一至四人，玩家与电脑同席。

- Grok: https://jin-yong-monopoly.apps.grok.bot
- GitHub Pages: https://teekokseng.github.io/jin-yong-monopoly/

```bash
npm install
npm run dev
npm run verify
```

`npm run verify` 会先做 TypeScript 构建，再跑纯逻辑校验：英雄被动、十五件道具、钱庄隔离、奇遇、小游戏、秘籍、破产，以及五十局电脑对战。

GitHub Pages 用 `VITE_BASE=/jin-yong-monopoly/` 构建。静态托管连不上线上房间时，页面只保留单人与电脑对局。
