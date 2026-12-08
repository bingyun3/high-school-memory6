declare const __APP_VERSION__: string;
import { useEffect, useRef, useState } from 'react';
import { ClassNames } from './ClassNames';
import { type DaylightState, Game, type InputMode, type InputPref, type SwitchState } from './game/Game';
import { SmartToggle } from './SmartToggle';
import { IdeaBook } from './IdeaBook';
import { TouchControls } from './TouchControls';
import type { BoardContent } from './game/chalkBoard';
import type { SeatPrompt } from './game/seating';
import type { SneakState } from './game/sneakGame';
import { SNEAK } from './game/config';
import { CLASS_NAME } from './game/classData';
import { CLASS_PHOTO_URL } from './game/builders/classPhoto';

type Stats = { fps: number; drawCalls: number; triangles: number };

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [locked, setLocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [namesOpen, setNamesOpen] = useState(false); // 第五十一轮：班级名单窗口
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [dragMode, setDragMode] = useState(false);
  // 第四十二轮：keyboard + mouse or touch layout (follows the input actually used; can be fixed in the menu)
  const [input, setInput] = useState<{ mode: InputMode; pref: InputPref }>({ mode: 'desktop', pref: 'auto' });
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    const check = () => setPortrait(window.innerHeight > window.innerWidth);
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);
  const touch = input.mode === 'touch';
  const [switches, setSwitches] = useState<SwitchState | null>(null);
  const [curtain, setCurtain] = useState<{ closed: boolean } | null>(null);
  const [daylight, setDaylight] = useState<DaylightState | null>(null);
  const [lightPanel, setLightPanel] = useState(false);
  const [ambienceVolume, setAmbienceVolume] = useState(.32);
  const [cabinet, setCabinet] = useState<{ open: boolean } | null>(null);
  const [seat, setSeat] = useState<SeatPrompt>(null);
  const [sneak, setSneak] = useState<SneakState | null>(null);
  const [boardPrompt, setBoardPrompt] = useState<{ id: 'back' | 'front'; label: string; hasContent: boolean } | null>(null);
  // 后黑板上的班级合影：靠近时给提示，点开后是大图
  const [photoNear, setPhotoNear] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const openPhoto = () => {
    const g = gameRef.current;
    if (!g) return;
    g.setUiModal(true); // 暂停操作、收起提示
    document.exitPointerLock?.(); // 让出鼠标
    setPhotoOpen(true);
  };
  const closePhoto = () => {
    setPhotoOpen(false);
    const g = gameRef.current;
    if (!g) return;
    g.setUiModal(false);
    const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
    if (active) g.requestLock();
  };
  const [idea, setIdea] = useState<{ id: 'back' | 'front'; label: string; aspect: number; initial: BoardContent | null } | null>(null);
  const openIdea = (id: 'back' | 'front') => {
    const g = gameRef.current;
    const z = g?.board(id);
    if (!g || !z) return;
    g.setUiModal(true); // pause the player, hide prompts
    document.exitPointerLock?.(); // free the mouse for typing and drawing
    setIdea({ id, label: z.label, aspect: z.aspect, initial: z.content ? structuredClone(z.content) : null });
  };
  const closeIdea = () => {
    setIdea(null);
    const g = gameRef.current;
    if (!g) return;
    g.setUiModal(false);
    // back to looking around: pointer lock needs a user gesture (a click or Enter counts, Esc does not);
    // without one the normal "点击继续" screen appears instead of falling back to drag-to-look
    const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true;
    if (active) g.requestLock();
  };

  // L: show / hide the light panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyL' && !e.repeat) setLightPanel((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 班级合影大图打开时，Esc 关掉它
  useEffect(() => {
    if (!photoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.stopPropagation();
        closePhoto();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [photoOpen]);

  useEffect(() => {
    const el = mountRef.current!;
    let game: Game | null = null;
    // let the loading screen paint before the (synchronous) scene build
    const id = requestAnimationFrame(() => {
      try {
        game = new Game(el, {
          onLockChange: (l, mode) => {
            setLocked(l);
            setDragMode(mode === 'drag');
            if (l) setStarted(true);
          },
          onStats: setStats,
          onSwitches: setSwitches,
          onCurtain: setCurtain,
          onDaylight: setDaylight,
          onCabinet: setCabinet,
          onSeat: setSeat,
          onSneak: setSneak,
          onBoard: setBoardPrompt,
          onOpenBoard: (id) => openIdea(id),
          onPhoto: setPhotoNear,
          onOpenPhoto: () => openPhoto(),
          onInputMode: (mode, pref) => setInput({ mode, pref }),
        });
        gameRef.current = game;
        setInput({ mode: game.inputMode, pref: game.inputPref });
        setReady(true);
      } catch (e) {
        console.error(e);
        setError(e instanceof Error ? e.message : String(e));
      }
    });
    return () => {
      cancelAnimationFrame(id);
      game?.dispose();
      gameRef.current = null;
    };
  }, []);

  const enter = () => gameRef.current?.requestLock();

  return (
    <div className={`app ${touch ? 'touch' : ''}`}>
      <div ref={mountRef} className="viewport" />

      {locked && <div className="crosshair" />}

      {locked && touch && !idea && gameRef.current && <TouchControls game={gameRef.current} seated={seat?.mode === 'stand'} />}
      {touch && portrait && <div className="rotate-hint">横屏体验更好：请把手机横过来（不需要全屏）</div>}

      {locked && dragMode && !touch && !photoOpen && (
        <div className="hint">当前浏览器不允许锁定鼠标：请按住鼠标左键拖动来转视角，WASD 移动，空格跳跃，Esc 暂停（用 Chrome 打开可直接用鼠标转视角）</div>
      )}

      {locked && switches && (
        <div className="switch-panel switch-card">
          <div className="switch-title">墙上开关</div>
          <div className="switch-row">
            <span className="key">E</span>
            <span className="switch-name">灯光</span>
            <span className={`state ${switches.lightsOn ? 'on' : ''}`}>{switches.lightsOn ? '开' : '关'}</span>
            <SmartToggle on={switches.lightsOn} onToggle={() => gameRef.current?.toggleLights()} label="灯光开关" />
          </div>
          <div className="switch-row">
            <span className="key">F</span>
            <span className="switch-name">风扇</span>
            <span className={`state ${switches.fanOn ? 'on' : ''}`}>{switches.fanOn ? '开' : '关'}</span>
            <SmartToggle on={switches.fanOn} onToggle={() => gameRef.current?.toggleFan()} label="风扇开关" />
          </div>
        </div>
      )}

      {/* 正对着合影时优先提示“放大查看”，免得两个提示框叠在一起 */}
      {locked && boardPrompt && !idea && !photoNear && (
        <div className="switch-panel">
          <div className="switch-title">{boardPrompt.label}</div>
          <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); openIdea(boardPrompt.id); }}>
            <span className="key">E</span> {boardPrompt.hasContent ? '修改我的想法' : '写下你的想法'}
          </button>
        </div>
      )}

      {locked && photoNear && !photoOpen && !idea && (
        <div className="switch-panel">
          <div className="switch-title">班级合影</div>
          <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); openPhoto(); }}>
            <span className="key">点击</span> 放大查看
          </button>
        </div>
      )}

      {idea && (
        <IdeaBook
          key={idea.id}
          boardName={idea.label}
          aspect={idea.aspect}
          initial={idea.initial}
          onCancel={closeIdea}
          onErase={() => {
            void gameRef.current?.submitBoard(idea.id, null);
            closeIdea();
          }}
          onSubmit={(c) => {
            void gameRef.current?.submitBoard(idea.id, c);
            closeIdea();
          }}
        />
      )}

      {locked && seat?.mode === 'stand' && seat.book && (seat.manga === 'read' || seat.manga === 'close') && (
        <div className="manga-panel">
          <div className="manga-title">
            {seat.book.label}
            <span className="manga-page">{seat.book.page}</span>
            <span className="manga-dir">{seat.book.rtl ? '右开本 · 从右往左读' : '左开本 · 从左往右读'}</span>
          </div>
          {seat.manga === 'close' && (
            <div className="manga-help">
              移动鼠标 平移 · 滚轮 / + − 缩放（{seat.book.zoom.toFixed(1)}×）· V {seat.book.view === 'spread' ? '跨页' : '单页'} · A D 翻页 · R 返回
            </div>
          )}
          {seat.book.placeholder && <div className="manga-note">占位页：正版内页尚未提供</div>}
          {seat.book.missing.length > 0 && !seat.book.placeholder && <div className="manga-note">《哆啦A梦》素材未提供，这是原创测试书。缺：{seat.book.missing.map((m) => m.replace(/^.*：/, '')).join('、')}</div>}
        </div>
      )}

      {locked && seat?.mode === 'stand' && seat.mySeat && !seat.manga?.match(/read|close|moving/) && (!sneak || sneak.phase === 'idle') && (
        <div className={`sneak-start ${touch ? 'tappable' : ''}`} onClick={touch ? () => gameRef.current?.sneakStart() : undefined}>
          <span className="key">Enter</span> {touch ? '点这里 ' : ''}开始小游戏「上课偷看漫画」· {SNEAK.roundSeconds} 秒{sneak?.best ? ` · 最高 ${sneak.best} 分` : ''}
        </div>
      )}
      {locked && sneak && (sneak.phase === 'ready' || sneak.phase === 'playing') && (
        <div className={`sneak-hud ${sneak.teacher === 'checking' ? 'look' : sneak.teacher === 'warning' ? 'warn' : ''}`}>
          <div className="sneak-time">{sneak.timeLeft}<small>秒</small></div>
          <div className="sneak-score">{sneak.score}<small>分</small></div>
          <div className="sneak-teacher">
            {sneak.phase === 'ready' ? '准备……' : sneak.teacher === 'writing' ? '老师在写板书（沙沙声）' : sneak.teacher === 'warning' ? '粉笔声停了——快收！' : sneak.teacher === 'turning' ? (sneak.looking ? '老师在看全班' : '老师转过来了！') : sneak.teacher === 'checking' ? '老师在看全班' : sneak.looking ? '老师在看全班' : '老师转回去了'}
          </div>
          <div className="sneak-rule">{sneak.reading ? `正在偷看 +${10}/秒` : 'Q 拿出 / 放下 · 长按 Q 藏进桌洞'}</div>
          {sneak.looking && sneak.deskRisk > 0 && (
            <div className="sneak-risk" title="桌上的漫画正被看着">
              <div style={{ width: `${Math.round(sneak.deskRisk * 100)}%` }} />
            </div>
          )}
        </div>
      )}
      {locked && sneak?.message && sneak.phase !== 'ended' && <div className={`sneak-msg ${sneak.messageKind}`}>{sneak.message}</div>}
      {/* 第四十轮：结算卡一直显示到玩家选择“再来一局”或“退出”；拿出漫画、起身也算退出。阅读中不显示，避免挡住漫画 */}
      {locked && sneak?.phase === 'ended' && seat?.mode === 'stand' && seat.mySeat && !seat.manga?.match(/read|close|moving/) && (
        <div className="sneak-result">
          <div className="sneak-result-title">{sneak.message || '本局结束'}</div>
          <div className="sneak-result-score">{sneak.score} 分{sneak.score > 0 && sneak.score >= sneak.best && <span className="sneak-result-best">新纪录</span>}</div>
          <div className="sneak-result-grid">
            <div><b>{sneak.readSeconds}</b> 秒<small>阅读时间</small></div>
            <div><b>{sneak.caught}</b> 次<small>被发现</small></div>
            <div><b>{sneak.safe}</b> 次<small>安全躲过</small></div>
            <div><b>{sneak.best}</b> 分<small>最高分</small></div>
          </div>
          <div className="sneak-result-actions">
            <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.sneakStart(); }}><span className="key">Enter</span> 再来一局</button>
            <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.sneakExit(); }}><span className="key">X</span> 退出</button>
          </div>
        </div>
      )}
      {locked && seat && (
        <div className="switch-panel">
          {seat.mode === 'sit' && (
            <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.seatKey(); }}>
              <span className="key">E</span> {seat.mine ? '坐到我的座位' : '坐下'}<span className="seat-label">{seat.label}</span>
            </button>
          )}
          {seat.mode === 'stand' && seat.manga === 'take' && (
            <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaKey(); }}>
              <span className="key">Q</span> 拿出漫画
            </button>
          )}
          {seat.mode === 'stand' && (seat.manga === 'read' || seat.manga === 'close') && seat.book && (
            <>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaTurn(-1); }}>
                <span className="key">A</span> {seat.book.rtl ? '下一页' : '上一页'}
              </button>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaTurn(1); }}>
                <span className="key">D</span> {seat.book.rtl ? '上一页' : '下一页'}
              </button>
              <button className={`switch-btn ${seat.manga === 'close' ? 'on' : ''}`} onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaCloseUp(); }}>
                <span className="key">R</span> {seat.manga === 'close' ? '退出阅读模式' : '阅读模式'}
              </button>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaKey(); }}>
                <span className="key">Q</span> 放下
              </button>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaHide(); }}>
                <span className="key">长按 Q</span> 藏进桌洞
              </button>
            </>
          )}
          {seat.mode === 'stand' && seat.manga === 'down' && (
            <>
              <button className="switch-btn on" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaKey(); }}>
                <span className="key">Q</span> 拿起
              </button>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); gameRef.current?.mangaHide(); }}>
                <span className="key">长按 Q</span> 藏进桌洞
              </button>
            </>
          )}
          {seat.mode === 'stand' && seat.hold != null && (
            <div className="hold-bar" title="长按 Q 藏进桌洞">
              <div className="hold-fill" style={{ width: `${Math.round(seat.hold * 100)}%` }} />
              <span>藏进桌洞…</span>
            </div>
          )}
          {seat.mode === 'stand' && (
            <button className="switch-btn" disabled={seat.manga === 'moving'} onClick={(e) => { e.currentTarget.blur(); gameRef.current?.seatKey(); }}>
              <span className="key">E</span> {seat.manga === 'read' || seat.manga === 'close' ? '收起漫画并起身' : '起身'}
            </button>
          )}
          {seat.mode === 'side' && <div className="switch-title">这里过不去：从这把椅子旁边的过道靠近</div>}
          {seat.mode === 'noroom' && <div className="switch-title">旁边没有地方站起来</div>}
        </div>
      )}

      {locked && cabinet && (
        <div className="switch-panel">
          <div className="switch-title">讲桌柜门</div>
          <button className={`switch-btn ${cabinet.open ? '' : 'on'}`} onClick={(e) => { gameRef.current?.toggleCabinet(); e.currentTarget.blur(); }}>
            <span className="key">E</span> {cabinet.open ? '关闭柜门' : '打开柜门'}
          </button>
        </div>
      )}

      {locked && curtain && (
        <div className="switch-panel">
          <div className="switch-title">窗帘</div>
          <button className="switch-btn on" onClick={(e) => { gameRef.current?.toggleCurtain(); e.currentTarget.blur(); }}>
            <span className="key">G</span> {curtain.closed ? '拉开窗帘' : '拉上窗帘'}
          </button>
        </div>
      )}

      {started && lightPanel && daylight && (
        <div className="light-panel">
          <div className="light-head">
            <span className="switch-title">光照</span>
            <span className="light-time">{daylight.time}</span>
            <span className="key">L</span>
          </div>
          {(
            [
              ['1', '太阳移动', 'sunMoves'],
              ['2', '云影', 'clouds'],
              ['3', '树影摆动', 'wind'],
            ] as const
          ).map(([k, name, field]) => (
            <div className="switch-row" key={field}>
              <span className="key">{k}</span>
              <span className="light-name">{name}</span>
              <SmartToggle on={daylight[field]} onToggle={() => gameRef.current?.setDaylight({ [field]: !daylight[field] })} label={name} />
            </div>
          ))}
          <div className="season-row">
            <span className="key">6</span>
            {(
              [
                ['spring', '春'],
                ['summer', '夏'],
                ['autumn', '秋'],
                ['winter', '冬'],
              ] as const
            ).map(([k, name]) => (
              <button key={k} className={`season-btn ${daylight.season === k ? 'on' : ''}`} onClick={(e) => { gameRef.current?.setSeason(k); e.currentTarget.blur(); }}>
                {name}
              </button>
            ))}
          </div>
          {daylight.season !== 'winter' && (
            <div className="season-row">
              <span className="key">9</span>
              {(
                [
                  ['afternoon', '下午'],
                  ['dusk', '晚霞'],
                ] as const
              ).map(([k, name]) => (
                <button key={k} className={`season-btn ${daylight.sky === k ? 'on' : ''}`} onClick={(e) => { gameRef.current?.setSkyPreset(k); e.currentTarget.blur(); }}>
                  {name}
                </button>
              ))}
            </div>
          )}
          {daylight.season === 'winter' && (
            <>
              <div className="switch-row">
                <span className="key">7</span>
                <span className="light-name">降雪</span>
                <SmartToggle on={daylight.snow !== 'off'} onToggle={() => gameRef.current?.setSnow(daylight.snow === 'off' ? 'heavy' : 'off')} label="降雪" />
              </div>
              <div className="season-row">
                <span className="key">8</span>
                {(
                  [
                    ['light', '小雪'],
                    ['heavy', '大雪'],
                  ] as const
                ).map(([k, name]) => (
                  <button key={k} className={`season-btn ${daylight.snow === k ? 'on' : ''}`} onClick={(e) => { gameRef.current?.setSnow(k); e.currentTarget.blur(); }}>
                    {name}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="light-buttons">
            <button className={`switch-btn ${daylight.paused ? 'on' : ''}`} onClick={(e) => { gameRef.current?.setDaylight({ paused: !daylight.paused }); e.currentTarget.blur(); }}>
              <span className="key">P</span>{daylight.paused ? '继续' : '暂停'}
            </button>
            <button className={`switch-btn ${daylight.fast ? 'on' : ''}`} onClick={(e) => { gameRef.current?.setDaylight({ fast: !daylight.fast }); e.currentTarget.blur(); }}>
              <span className="key">4</span>{daylight.fast ? '加速演示中' : '正常速度'}
            </button>
            <button className="switch-btn" onClick={(e) => { gameRef.current?.setQuality(daylight.quality === 'high' ? 'smooth' : 'high'); e.currentTarget.blur(); }}>
              <span className="key">5</span>{daylight.quality === 'high' ? '高画质' : '流畅'}
            </button>
            <button className="switch-btn" onClick={(e) => { gameRef.current?.resetDaylightTime(); e.currentTarget.blur(); }}>
              <span className="key">0</span>回到 16:00
            </button>
          </div>
        </div>
      )}

      {locked && stats && !touch && (
        <div className="hud">
          {stats.fps} FPS · {stats.drawCalls} draw calls
        </div>
      )}

      {!locked && !idea && (
        <div className="overlay" onClick={ready && !touch ? enter : undefined}>
          {/* 触屏模式只有“点击继续”按钮能继续：暂停时还按着屏幕的手指松开，不会误把游戏点回去 */}
          <div className="panel">
            <h1>High School Memory</h1>
            <p className="sub">{CLASS_NAME} · 第一人称 3D 教室</p>
            {error ? (
              <p className="error">WebGL 初始化失败：{error}</p>
            ) : ready ? (
              <button className="start" onClick={enter}>
                {started ? '点击继续' : '点击进入教室'}
              </button>
            ) : (
              <p className="loading">正在搭建教室…</p>
            )}
            <label onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '16px 0', color: '#e5e5e5' }}>
              环境音 <input type="range" min="0" max="1" step="0.05" value={ambienceVolume} aria-label="环境音音量" onChange={(e) => { const v = Number(e.target.value); setAmbienceVolume(v); gameRef.current?.setAmbienceVolume(v); }} />
              <span>{Math.round(ambienceVolume * 100)}%</span>
            </label>
            <div className="input-choice" onClick={(e) => e.stopPropagation()}>
              操作方式
              {(
                [
                  ['auto', `自动（现在：${touch ? '触屏' : '键盘鼠标'}）`],
                  ['desktop', '键盘鼠标'],
                  ['touch', '手机触屏'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} className={`switch-btn ${input.pref === v ? 'on' : ''}`} onClick={(e) => { e.currentTarget.blur(); gameRef.current?.setInputPref(v); }}>
                  {label}
                </button>
              ))}
            </div>
            <div className="names-entry" onClick={(e) => e.stopPropagation()}>
              <button className="switch-btn" onClick={(e) => { e.currentTarget.blur(); setNamesOpen(true); }}>
                班级名单…
              </button>
              <span>导入你们班的名字</span>
            </div>
            <p className="credits">
              环境音录音（Wikimedia Commons）：风与树叶 Gravity Sound（CC BY 4.0）· 白头鹎 The Nature Box（CC0）· 麻雀 Derek Paulo、珠颈斑鸠 Peter Russell（CC BY-SA 4.0，已剪辑）
            </p>
            {touch ? (
              <ul className="keys touch-keys">
                <li>左下拖动 移动</li>
                <li>右侧滑动 转视角</li>
                <li>准星对准椅子、窗帘等，右侧出现按钮，点按钮坐下 / 起身 / 拉窗帘</li>
                <li>右下“跳”“蹲”，右上“Ⅱ”暂停</li>
              </ul>
            ) : (
            <ul className="keys">
              <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动</li>
              <li><kbd>鼠标</kbd> 转动视角</li>
              <li><kbd>Shift</kbd> 加速跑</li>
              <li><kbd>空格</kbd> 跳跃</li>
              <li><kbd>C</kbd> 按住蹲下，松开起身（头顶有东西时保持蹲着）</li>
              <li><kbd>E</kbd><kbd>F</kbd> 前门边开关灯 / 风扇；<kbd>E</kbd> 在讲桌后开关柜门</li>
              <li><kbd>G</kbd> 在窗前拉窗帘</li>
              <li><kbd>Esc</kbd> 暂停 / 释放鼠标</li>
              <li><kbd>L</kbd> 光照面板（<kbd>P</kbd> 暂停，<kbd>1</kbd>–<kbd>3</kbd> 太阳 / 云 / 树影，<kbd>4</kbd> 加速演示，<kbd>5</kbd> 画质，<kbd>6</kbd> 季节）</li>
              <li><kbd>O</kbd> 开关环境光遮蔽</li>
            </ul>
            )}
          </div>
          {namesOpen && <ClassNames onClose={() => setNamesOpen(false)} />}
          {/* 只在开始界面显示（进入教室后暂停时不显示）：左下版本和使用说明，右下作者署名 */}
          {!started && (
            <>
              <p className="about-line">版本 {__APP_VERSION__} · MIT 开源，欢迎在此基础上继续改</p>
              <p className="signature">制作：闫冰云</p>
            </>
          )}
        </div>
      )}

      {/* 后黑板上的班级合影：点开以后铺满屏幕，点一下或按 Esc 关掉 */}
      {photoOpen && (
        <div className="photo-layer" onClick={closePhoto} role="dialog" aria-modal="true" aria-label="班级合影">
          <img className="photo-img" src={CLASS_PHOTO_URL} alt="高三六班合影" />
          <p className="photo-tip">点击任意位置关闭（Esc 也可以）</p>
        </div>
      )}
    </div>
  );
}
