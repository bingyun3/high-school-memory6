环境音素材（第四十一轮）
========================

游戏里用到三个文件，都是从下列真实录音剪辑、滤波、音量归一后转成 AAC（.m4a，单声道，64 kbps）的。
原始文件都来自 Wikimedia Commons，下载日期 2026-11-25。原始文件没有放进项目。

1) wind-leaves.m4a —— 风吹树林（循环底层，116 秒）
   原始：File:Leaves in the wind (Gravity Sound).wav
   作者：Gravity Sound
   许可：CC BY 4.0  https://creativecommons.org/licenses/by/4.0/
   页面：https://commons.wikimedia.org/wiki/File:Leaves_in_the_wind_(Gravity_Sound).wav
   改动：截取 12–132 s，混成单声道，110 Hz 以下与 7 kHz 以上滚降，RMS 归一到 −22 dBFS；
         游戏运行时把首尾交叉淡化成无缝循环。

2) leaves-rustle.m4a —— 树叶沙沙声（叠加层）
   原始：File:Rustling leaves (Gravity Sound).wav
   作者：Gravity Sound
   许可：CC BY 4.0  https://creativecommons.org/licenses/by/4.0/
   页面：https://commons.wikimedia.org/wiki/File:Rustling_leaves_(Gravity_Sound).wav
   改动：截取 2.5–14.9 s（避开 15.3 s 和 15.7 s 两处像手碰树叶的尖声），混成单声道，只保留 700 Hz–9 kHz，
         软限幅（峰值 ≤ −12 dBFS）。

3) birds.m4a —— 14 段单次鸟鸣，首尾相接（每段之间空 0.3 s；每段的起点和长度写在 src/game/ambience.ts 的 BIRD_CLIPS 里）
   a. 白头鹎 Light-vented bulbul (Pycnonotus sinensis)，3 段
      原始：File:Pycnonotus sinensis call.ogg（2024-01-18 录于台湾高雄）
      作者：The Nature Box
      许可：CC0 1.0（公有领域贡献）
      页面：https://commons.wikimedia.org/wiki/File:Pycnonotus_sinensis_call.ogg
      截取：0.12–1.05 s、8.2–9.6 s、1.45–3.45 s
   b. 麻雀 Eurasian tree sparrow (Passer montanus)，7 段
      原始：File:Passer montanus - Eurasian Tree Sparrow XC347807.mp3（xeno-canto XC347807）
      作者：Derek Paulo
      许可：CC BY-SA 4.0  https://creativecommons.org/licenses/by-sa/4.0/
      页面：https://commons.wikimedia.org/wiki/File:Passer_montanus_-_Eurasian_Tree_Sparrow_XC347807.mp3
      截取：2.35–4.2、5.05–6.75、9.55–11.7、13.35–14.35、16.2–18.45、20.3–21.4、22.25–23.25 s
   c. 珠颈斑鸠 Spotted dove (Spilopelia chinensis)，4 段
      原始：File:Spilopelia chinensis - Spotted Dove XC497557.mp3（xeno-canto XC497557）
      作者：Peter Russell
      许可：CC BY-SA 4.0  https://creativecommons.org/licenses/by-sa/4.0/
      页面：https://commons.wikimedia.org/wiki/File:Spilopelia_chinensis_-_Spotted_Dove_XC497557.mp3
      截取：23.55–25.05、42.65–44.25、52.15–53.95、60.95–62.45 s
   每段的处理：混成单声道，高通（白头鹎 900 Hz、麻雀 1.5 kHz、斑鸠 280 Hz 到 1.8 kHz 带通），
   首尾淡入淡出 30 ms（斑鸠 80 ms），峰值归一到 −6 dBFS。

许可说明
- CC BY 4.0 / CC BY-SA 4.0：使用时需要署名（作者、来源、许可）。本文件就是署名记录；游戏的“关于 / 说明”里也应保留这些信息。
- CC BY-SA 4.0 的两段鸟鸣经过剪辑（属于改编），所以 birds.m4a 里来自麻雀和珠颈斑鸠的部分同样按 CC BY-SA 4.0 提供。
  这只约束这些音频本身，不影响游戏的其他代码和素材。
- 白头鹎录音是 CC0，可以自由使用。
- 没有使用任何人声、笑声或人群声。
