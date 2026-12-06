# AGENTS.md — notes for AI coding agents

This file tells an AI coding agent (Claude Code, Cursor, Codex, …) how this project is put together and how to change it safely. Humans: see `README.md`.

## What this is
A first-person 3D high-school classroom in the browser. React 19 renders only the UI overlay. Everything 3D is plain Three.js r187, written in TypeScript and built with Vite 8. There is no game engine, no physics library, and no external 3D files except the first-person arm (`src/assets/hands/arm_right.glb`). The classroom, furniture, teacher, trees and buildings are all generated in code.

Most comments and all UI text are in Simplified Chinese. Keep new UI text in Chinese. Comments can be Chinese or English.

## Commands
```bash
npm install
npm run dev          # http://127.0.0.1:5173 — hot reload
npm run typecheck    # tsc, strict, noUnusedLocals / noUnusedParameters
npm run build        # typecheck + production build to dist/
npm run build:single # one self-contained release/HighSchoolMemory.html (all assets inlined)
```
There is no unit-test suite. Verify changes by running the game and looking at it (see “Checking your change”).

## Map of the code
- `src/main.tsx` → `src/App.tsx`: the overlay UI (start / pause screen, prompts, light panel, touch controls, class-list window). It creates one `Game`.
- `src/game/Game.ts`: the renderer, the main loop (`frame`), input, pointer lock, pause, and the wiring of every subsystem. It is large. Search it for the feature you need instead of reading it top to bottom.
- `src/game/config.ts`: **the single place for layout and tuning numbers**: room size, desks and seats, windows, beams, lights, the courtyard buildings and trees outside, timings, and touch settings. Each value carries a source tag: `[照片]` (from a photo), `[视频]` (from a video), `[用户]` (the author said so), `[估算]` (an estimate). Put new numbers here with a tag rather than hard-coding them in builders.
- `src/game/builders/*`: one module per part of the scene. `room.ts` (walls, doors, windows), `front.ts` (platform, blackboard), `desks.ts` (63+2 desk sets, instanced), `curtains.ts`, `outdoor.ts` (ground, sky, trees, seasons), `campusCourtyard.ts` (buildings outside), `cloudSky.ts`, `snowfall.ts`, `classNotices.ts`, and others.
- `src/game/models/*`: procedural models (desk, stool, AC unit, teacher, comic book, and others).
- `src/game/textures.ts`: canvas-drawn textures (wood grain, tiles, chalk writing, banners, the duty board).
- Gameplay:
  - `Player.ts` and `collision.ts` (circle vs axis-aligned boxes, steps);
  - `seating.ts` (sit / stand);
  - `manga.ts`, `mangaPages.ts`, `mangaBooks.ts` (the comic in the desk, reading mode);
  - `sneakGame.ts` (the sneak-reading mini-game);
  - `teacher.ts` (teacher writing / turning, IK).
- Lighting:
  - `daylight.ts` (sun path, seasons, afternoon / dusk);
  - `gi.ts` and `lighting.ts` (baked-ish indirect light probes for the room).

  Outdoor materials ignore the indoor GI (`userData.gi = true`) and use their own sky environment map.
- `src/game/classData.ts`: the class names (roster, roles, praise, reminders, class log). There are defaults, and a player can import their own through `src/ClassNames.tsx`. The import is stored in `localStorage` (`hs3d.classData.v1`) and read once at startup, so saving reloads the page.
- `src/game/ambience.ts`: wind, leaves and birds from real recordings, with their own AudioContext.
- `src/TouchControls.tsx`: the phone layout (floating joystick, swipe to look, buttons). The input mode follows the actual input (touch vs mouse).

## Conventions and constraints
- **Coordinates**: metres, Y up. The room interior spans `ROOM.xMin..xMax` × `ROOM.zMin..zMax`. The front board is at −Z. The outdoor windows are on the −X wall, so outside is −X. The corridor is +X. Player yaw: forward = (−sin yaw, −cos yaw), so facing the windows is yaw = π/2.
- **Performance budget**: the scene is about 850–1400 draw calls and must stay smooth on phones. Merge static geometry per material (see the `fbox` / `flush` batching in `campusCourtyard.ts`), use `InstancedMesh` for repeats, and don't add real-time lights or shadow casters casually. Measure with the FPS / draw-call HUD, which shows while the mouse is locked on desktop.
- **No runtime network access**: the single-file build inlines every asset (`assetsInlineLimit` in `vite.config.ts`). Don't load anything from a CDN or URL at runtime. Import assets so that Vite bundles them.
- **Assets and licenses**: only add assets you have the right to distribute. Record the source and license in `THIRD_PARTY_NOTICES.md` (CC BY needs attribution; the recordings are also credited on the start screen). Don't put copyrighted comic pages or photos into the repo. The `doraemon-*` comic folders are intentionally empty.
- **Keep what exists**: when changing one feature, don't restyle or move unrelated parts of the classroom or UI. Desktop keyboard / mouse and phone touch both have to keep working.
- **TypeScript is strict** and fails on unused variables. Run `npm run typecheck` before you finish.
- Comments may mention 第N轮 (“round N”): the project was built in numbered rounds. The per-round notes and screenshots are not included in this repository.

## Checking your change
1. `npm run dev`, open the page and click 点击进入教室.
2. For automated checks or screenshots, open the page with `?debug` (or use the dev server): this exposes the game as `window.__hs3d`. Useful calls:
   ```js
   const g = window.__hs3d;
   g.renderer.setAnimationLoop(null); g.fixedDt = 1 / 60;   // step the game yourself
   g.frame();                                               // advance one frame
   g.player.setPose(x, z, yaw, pitch);                      // e.g. (-3.6, 0.1, Math.PI / 2, -0.05) = at the middle window
   g.setSeason('spring' | 'summer' | 'autumn' | 'winter'); g.setSkyPreset('afternoon' | 'dusk');
   g.debugTopView(true);                                    // top-down plan of the room
   ```
3. Look at the result (a screenshot, not just the code). Check desktop size and a phone-landscape size (for example 844×390 with touch emulation) when you change UI. Check the console for errors.
4. `npm run build` (and `npm run build:single` if you touched assets or the build) must succeed.
