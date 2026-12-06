import { useEffect, useRef, useState } from 'react';
import type { Game } from './game/Game';
import { TOUCH } from './game/config';

/**
 * 第四十二轮：手机横屏触屏操作（只在触屏模式、游戏进行中显示）。
 * - 左半屏：按下的位置出现浮动摇杆，拖动控制前后左右，力度决定速度；
 * - 右半屏空白处：滑动转视角（不需要鼠标锁定）；
 * - 两只手可以同时操作：每根手指单独跟踪（pointerId），一根管移动、一根管视角，其余手指忽略；
 * - 手指抬起、触控被系统取消、组件卸载（暂停）或页面失去焦点时，移动和视角立即停止。
 * 交互按钮（坐下、起身、拉窗帘……）仍然是 App 里原来的那些按钮，触屏模式下移到右侧，可以直接点。
 */
export function TouchControls({ game, seated = false }: { game: Game; seated?: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const stickId = useRef<number | null>(null);
  const lookId = useRef<number | null>(null);
  const base = useRef({ x: 0, y: 0 });
  const last = useRef({ x: 0, y: 0 });
  const [stick, setStick] = useState<{ bx: number; by: number; kx: number; ky: number } | null>(null);
  const [crouch, setCrouch] = useState(false);
  // 蹲下按钮：按住蹲、松开站（同电脑的 C 键；头顶有东西时会继续蹲着，直到能站起来）
  const crouchId = useRef<number | null>(null);
  const crouchUp = (e: React.PointerEvent) => {
    if (e.pointerId !== crouchId.current) return;
    crouchId.current = null;
    game.touchCrouch(false);
    setCrouch(false);
  };

  const stopStick = () => {
    stickId.current = null;
    setStick(null);
    game.touchMove(0, 0);
  };
  const stopAll = () => {
    stopStick();
    lookId.current = null;
    crouchId.current = null;
    game.touchCrouch(false);
    setCrouch(false);
  };

  // the held crouch is also cleared by the game (sitting down, pausing): keep the button in step
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!game.crouchOn && crouchId.current !== null) crouchId.current = null; // cleared by the game (sat down, paused)
      setCrouch(game.crouchOn);
    }, 250);
    return () => window.clearInterval(id);
  }, [game]);

  // pausing (unmount), losing focus, going to the background: nothing may keep moving
  useEffect(() => {
    const onBlur = () => stopAll();
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onBlur);
      game.touchMove(0, 0);
      game.touchCrouch(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game]);

  const R = TOUCH.stickRadius;
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return; // the desktop never shows this layer, but be safe
    const w = window.innerWidth;
    if (e.clientX < w * 0.45 && stickId.current === null) {
      stickId.current = e.pointerId;
      // the stick appears under the thumb (kept away from the screen edge so the knob can travel)
      const bx = Math.max(R + 12, e.clientX);
      const by = Math.min(window.innerHeight - R - 12, e.clientY);
      base.current = { x: bx, y: by };
      setStick({ bx, by, kx: e.clientX - bx, ky: e.clientY - by });
    } else if (lookId.current === null) {
      lookId.current = e.pointerId;
      last.current = { x: e.clientX, y: e.clientY };
    } else return;
    try {
      layer.current?.setPointerCapture(e.pointerId); // keep receiving this finger even over a button
    } catch {
      /* not capturable (already released): the move / up events still reach the layer */
    }
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerId === stickId.current) {
      let dx = e.clientX - base.current.x;
      let dy = e.clientY - base.current.y;
      const l = Math.hypot(dx, dy);
      if (l > R) {
        dx *= R / l;
        dy *= R / l;
      }
      setStick({ bx: base.current.x, by: base.current.y, kx: dx, ky: dy });
      // direction from the base, strength past the dead zone (0..1)
      const m = Math.min(1, l / R);
      const live = m < TOUCH.stickDeadZone ? 0 : (m - TOUCH.stickDeadZone) / (1 - TOUCH.stickDeadZone);
      const lc = Math.min(l, R);
      game.touchMove(lc > 0 ? (dx / lc) * live : 0, lc > 0 ? (-dy / lc) * live : 0);
    } else if (e.pointerId === lookId.current) {
      const dx = e.clientX - last.current.x;
      const dy = e.clientY - last.current.y;
      last.current = { x: e.clientX, y: e.clientY };
      // a jump this large in one event is a glitch (lost events, a re-sent position), never a real swipe
      if (Math.abs(dx) > 250 || Math.abs(dy) > 250) return;
      game.touchLook(dx, dy);
    }
  };
  const onUp = (e: React.PointerEvent) => {
    if (e.pointerId === stickId.current) stopStick();
    if (e.pointerId === lookId.current) lookId.current = null;
  };

  // buttons must not start a look swipe underneath them
  const release = (e: React.PointerEvent) => (e.currentTarget as HTMLElement).classList.remove('pressed');
  const btn = (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      (e.currentTarget as HTMLElement).classList.add('pressed'); // brief press feedback (:active does not fire here)
      fn();
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
  });

  return (
    <>
      <div
        ref={layer}
        className="touch-layer"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onLostPointerCapture={onUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        {stick ? (
          <div className="touch-stick" style={{ left: stick.bx, top: stick.by }}>
            <div className="touch-knob" style={{ transform: `translate(${stick.kx}px, ${stick.ky}px)` }} />
          </div>
        ) : (
          <div className="touch-stick idle">
            <div className="touch-knob" />
            <span>移动</span>
          </div>
        )}
        <div className="touch-look-hint">右侧滑动 转视角</div>
      </div>
      <div className="touch-buttons" hidden={seated}>
        <button className="touch-btn" aria-label="跳跃" {...btn(() => game.touchJump())}>
          <JumpIcon />
        </button>
        <button
          className={`touch-btn ${crouch ? 'on' : ''}`}
          aria-label="蹲下"
          aria-pressed={crouch}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            crouchId.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId); // a thumb sliding off the button keeps crouching
            } catch {
              /* not capturable */
            }
            game.touchCrouch(true);
            setCrouch(true);
          }}
          onPointerUp={crouchUp}
          onPointerCancel={crouchUp}
          onLostPointerCapture={crouchUp}
        >
          <CrouchIcon />
        </button>
      </div>
      <button className="touch-pause" aria-label="暂停" {...btn(() => game.pause())}>
        Ⅱ
      </button>
    </>
  );
}

/**
 * 第四十二轮补充：动作图标（内置 SVG，跟随按钮文字颜色 currentColor，任意缩放都清晰）。
 * 两个图标同一套画法：24×24、线宽 2、圆头；左侧一个箭头表示方向，下方一条地面线。
 */
function JumpIcon() {
  // 起跳：双臂向斜上方张开、双膝收起，脚和地面线之间留出空隙；左侧向上箭头
  return (
    <svg className="touch-icon" viewBox="1 1.5 22 22" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 8v4.8" />
        <path d="M10.4 6.2 14 8.6l3.6-2.4" />
        <path d="M14 12.8l-2.7 1.8 1.1 2.8" />
        <path d="M14 12.8l2.7 1.8-1.1 2.8" />
        <path d="M9.2 22h9.6" />
        <path d="M4.6 14V5.6M2.4 7.8l2.2-2.2 2.2 2.2" />
      </g>
      <circle cx="14" cy="4.4" r="2.1" fill="currentColor" />
    </svg>
  );
}
function CrouchIcon() {
  // 下蹲：上身前倾、双臂前伸，大腿向前、小腿向下，脚踩在地面线上；左侧向下箭头
  return (
    <svg className="touch-icon" viewBox="1 1.5 22 22" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13.8 11.2 11 16" />
        <path d="M12.8 12.9l4.6 1.4" />
        <path d="M11 16h5l-1.4 4.6h2" />
        <path d="M9.2 22h9.6" />
        <path d="M4.6 5.6V14M2.4 11.8l2.2 2.2 2.2-2.2" />
      </g>
      <circle cx="15" cy="8.6" r="2.1" fill="currentColor" />
    </svg>
  );
}
