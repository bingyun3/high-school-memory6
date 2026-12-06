# Third-party notices / 第三方许可声明

The MIT license in `LICENSE` covers this project's own code and assets. The items below come from other people and keep their own licenses. If you redistribute the game (including a single-file build), keep these notices.

本项目自己的代码和素材按 `LICENSE`（MIT）发布。下面这些来自第三方，以各自的许可为准；转发游戏（包括单文件离线包）时请保留这些声明。

## Libraries (npm dependencies, bundled into builds)

| Library | License | Source |
|---|---|---|
| three.js 0.187 (incl. `examples/jsm` GLTFLoader, BufferGeometryUtils) | MIT, © three.js authors | https://github.com/mrdoob/three.js |
| React 19, React DOM 19, scheduler | MIT, © Meta Platforms, Inc. and affiliates | https://github.com/facebook/react |

Their full license texts are in `node_modules/<package>/LICENSE` after `npm install`.

## UI components (adapted)

| File | Original | License |
|---|---|---|
| `src/SmartToggle.tsx`, toggle styles in `src/styles.css` | Uiverse.io, by Type-Delta — https://uiverse.io/Type-Delta/smart-fox-47 | MIT, © Type-Delta |
| `src/IdeaBook.tsx`, `src/IdeaBook.css` (blackboard editor flip-book) | Uiverse.io, by eslam-hany (Eslam Hany) — https://uiverse.io/eslam-hany/selfish-bobcat-73 | MIT, © eslam-hany |

## Models

| File | Original | License |
|---|---|---|
| `src/assets/hands/arm_right.glb` (first-person hand and forearm) | Microsoft Rocketbox avatar library, Male_Adult_01 (right hand and forearm only) — https://github.com/microsoft/Microsoft-Rocketbox | MIT, © 2020 Microsoft — full text: `public/assets/hands/LICENSE-rocketbox.md` |
| `assets-src/webxr-hand/generic-hand-right.glb` (dev tool `handlab.html` only, not in the game) | `@webxr-input-profiles/assets` 1.0.20 — https://github.com/immersive-web/webxr-input-profiles | MIT, © 2019 Amazon — full text: `assets-src/webxr-hand/LICENSE-generic-hand.md` |

## Font

| File | Original | License |
|---|---|---|
| `src/assets/fonts/ZhiMangXing-GB2312.woff2` (chalk handwriting on the boards) | Zhi Mang Xing — https://github.com/googlefonts/zhimangxing | SIL Open Font License 1.1 — full text: `src/assets/fonts/OFL-ZhiMangXing.txt` |

## Sound recordings (Wikimedia Commons)

Edited clips in `src/assets/audio/` (trims, filters and fades are listed in `src/assets/audio/README.txt`).

| Clip | Original file | Author | License |
|---|---|---|---|
| Wind in trees | Leaves in the wind (Gravity Sound).wav | Gravity Sound | CC BY 4.0 |
| Leaves rustling | Rustling leaves (Gravity Sound).wav | Gravity Sound | CC BY 4.0 |
| Light-vented bulbul | Pycnonotus sinensis call.ogg | The Nature Box | CC0 1.0 |
| Eurasian tree sparrow | Passer montanus – Eurasian Tree Sparrow XC347807.mp3 | Derek Paulo | CC BY-SA 4.0 |
| Spotted dove | Spilopelia chinensis – Spotted Dove XC497557.mp3 | Peter Russell | CC BY-SA 4.0 |

The sparrow and dove clips in `birds.m4a` are adaptations and stay under CC BY-SA 4.0; that applies to those audio clips only. The game also credits the recordings on its start screen — please keep that line.

- CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/
- CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/

## Comic

`src/assets/manga/classmates-math-v1/` (《同桌的函数搬家记》) is the author's original work and is covered by `LICENSE` with the rest of the project. The `doraemon-*` folders are empty placeholders: do not put copyrighted comic pages into the repository.
