# High School Memory · 高中教室 3D

一个以真实高三教室为原型的第一人称 3D 小游戏，用浏览器就能玩。可以在教室里走动、坐下、拉窗帘、开关灯和风扇、在黑板上写字，从课桌里拿出漫画看，玩“上课偷看漫画”小游戏；窗外是二楼看出去的校园内庭院，有四季和傍晚的变化。电脑键鼠和手机横屏触屏都能玩。

A first-person 3D high-school classroom that runs in the browser (React + Three.js + TypeScript + Vite). Walk around, sit down, draw on the blackboard, read a comic from your desk, sneak-read during class without the teacher noticing. Desktop and phone (landscape, touch) are supported.

**▶ 在线试玩：https://highschool3d.vercel.app** （电脑用 Chrome / Edge；手机请横屏）

![游玩画面：教室、走到窗边、窗外的四季](screenshots/demo.gif)

制作：陳千俞 · MIT License · 欢迎 fork 后接着改

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/xuyangc74-a11y/high-school-memory)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fxuyangc74-a11y%2Fhigh-school-memory)

- **Codespaces**：不用在自己电脑上装任何东西，在云端打开一个能直接运行和改代码的环境（需要登录 GitHub）。
- **Deploy with Vercel**：把这个项目复制到你的账号并部署成你自己的网址。

## 快速开始

需要 Node.js 20 或更新版本。

```bash
npm install
npm run dev          # 打开 http://127.0.0.1:5173
```

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发服务器，改代码自动刷新 |
| `npm run typecheck` | 只做 TypeScript 类型检查 |
| `npm run build` | 类型检查 + 生产构建，输出到 `dist/`（可以直接部署到 Vercel、Netlify、GitHub Pages 等静态托管） |
| `npm run build:single` | 打包成**一个**自带全部素材的 `release/HighSchoolMemory.html`，双击就能离线玩，适合发给朋友 |

## 操作

- **电脑**：WASD 移动 · 鼠标转视角 · Shift 跑 · 空格跳 · 按住 C 蹲 · E 坐下 / 起身 / 开柜门 · G 拉窗帘 · Esc 暂停 · L 光照面板（季节、时间、画质）· O 开关环境光遮蔽
- **手机横屏**：左半屏拖动移动，右半屏滑动转视角，右侧按钮交互，右下跳 / 蹲，右上暂停

## 把名字换成你们班的

开始界面点 **“班级名单…”**，把你们班的名单粘贴进去（或导入 .txt 文件），保存后，班务栏、表扬栏、班级提醒和后黑板的班级日志都会换成你们班的名字。名单只保存在你自己的浏览器里。

文件格式（也可以只贴一列名字）：

```
[名单]
张三、李四、王五
[职务]
班长：张三
语文课代表：李四
[值日班长]
王五
[值周班长]
张三
[表扬栏]
表扬李四同学：每天认真值日。
[班级提醒]
王五：请按时交作业。
```

默认名单是作者班级的；公告里的表扬和提醒都是游戏情节。

## 在这个基础上继续 vibe coding

项目一开始就是和 AI 一起一轮一轮做出来的，很适合接着让 AI 改。

**最快的上手方式**：点上面的 **Fork** 复制一份到你的账号 → 用 GitHub Desktop 克隆到电脑（或者直接点 Codespaces 在云端打开）→ `npm install`、`npm run dev` → 用 AI 编程工具打开文件夹，用中文说你想改什么 → 在浏览器里看效果，满意了提交 → 想给别人玩，就在 Vercel 导入你 fork 的仓库。

建议：

1. 用 Claude Code、Cursor、Codex 等工具打开这个文件夹，让它先读 **`AGENTS.md`**（Claude Code 会自动读 `CLAUDE.md`，它指向同一份说明）。里面写了项目结构、约定和怎么自测。
2. 一次只提一个具体的改动，并说清楚“在哪里、看起来怎样、不能动什么”。例如：
   - “在教室后墙加一个挂钟，和前墙的钟同样式，不要挡住后黑板。”
   - “把窗外的季节默认改成冬天，下雪。”
   - “漫画小游戏里老师回头的间隔再随机一点，范围 4–9 秒。”
3. 让 AI 改完后自己截图验证（`npm run dev` 后在浏览器里看），而不是只看代码。
4. 想换掉的东西大多在 `src/game/config.ts`：教室尺寸、座位、窗外楼的位置和高度、树、光照参数等都集中在这里，每项都标了来源（[照片] / [估算] / [用户]）。

### 可以做的改进（适合第一次参与）

挑一个，交给你的 AI 去做，做好了欢迎发 pull request。更多见 [Issues](https://github.com/xuyangc74-a11y/high-school-memory/issues)（标着 `good first issue` 的最适合上手）。

- 后墙加一个挂钟，和前墙的钟同样式，显示真实时间
- 下课铃：每隔一段时间响一次，老师停下讲课
- 晚自习模式：天黑、开灯，窗外是夜景
- 换校服 / 换窗帘颜色的设置
- 黑板上的板书可以换成别的科目
- 班级名称（高三（10）班）也能在“班级名单”窗口里改
- 教室里多几个能互动的东西：饮水机、讲台上的粉笔盒、后门

欢迎 fork、提 issue 和 pull request。

## 项目结构

```
src/
  App.tsx              界面：开始 / 暂停界面、按钮、提示、班级名单窗口入口
  ClassNames.tsx       “班级名单”导入窗口
  TouchControls.tsx    手机触屏操作层
  game/
    Game.ts            渲染器、主循环、输入、各系统的总装
    config.ts          ★ 布局和参数集中配置
    Player.ts          第一人称移动、跳、蹲
    collision.ts       碰撞
    seating.ts         坐下 / 起身
    manga*.ts          课桌里的漫画、阅读模式
    sneakGame.ts       “上课偷看漫画”小游戏
    teacher.ts         老师的动作（写字、回头检查）
    daylight.ts        太阳、季节、时段
    gi.ts / lighting.ts 室内间接光
    ambience.ts        环境音（风、树叶、鸟鸣）
    classData.ts       班级名单（默认值 + 玩家导入）
    builders/          教室各部分：墙和门窗、讲台黑板、课桌、窗帘、窗外庭院和天空 …
    models/            课桌、凳子、空调、老师等模型（全部用代码生成）
  assets/              漫画页、字体、环境音、手臂模型
scripts/make-single-file.mjs   把构建结果内联成单个 HTML
```

另外几个页面是开发用的小工具（`sample.html` 家具样品、`handlab.html` / `rblab.html` / `armexport.html` 手部模型），不属于游戏本身。

## 许可

- 本项目的代码和原创素材（包括漫画《同桌的函数搬家记》）：[MIT](LICENSE)。
- 第三方库、模型、字体和环境音录音各有许可，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。转发游戏时请保留开始界面上的录音署名。
- 请不要把有版权的漫画、图片放进仓库（`doraemon-*` 文件夹只是空的占位）。
