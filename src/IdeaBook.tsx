/*
 * From Uiverse.io by eslam-hany - https://uiverse.io/eslam-hany/selfish-bobcat-73
 * MIT License, Copyright (c) eslam-hany (Eslam Hany)
 *
 * The flip-book card adapted as the blackboard editor: the cover ("Show your idea") turns open on hover
 * (0.5 s, 80°, around its left edge) and the inner page — the original's "Hello" — holds the editor:
 * typing or freehand drawing, then submit to the board. Styles live in IdeaBook.css, scoped to .ib-root.
 */
import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import './IdeaBook.css';
import { handFont, loadHandFont } from './game/handwriting';
import { type BoardContent, CHALK_COLORS, ERASER_WIDTH, PEN_WIDTHS, type Stroke, drawStrokes, hasInk } from './game/chalkBoard';

interface Props {
  /** shown in the page header, e.g. "后黑板" */
  boardName: string;
  /** width / height of the board area (the drawing pad uses the same proportion) */
  aspect: number;
  initial: BoardContent | null;
  onSubmit: (c: BoardContent) => void;
  onErase: () => void;
  onCancel: () => void;
}

export function IdeaBook({ boardName, aspect, initial, onSubmit, onErase, onCancel }: Props) {
  const [mode, setMode] = useState<'text' | 'draw'>(initial?.mode ?? 'text');
  // each mode keeps its own draft; the current mode is what gets submitted
  const [text, setText] = useState(initial?.text ?? '');
  const [strokes, setStrokes] = useState<Stroke[]>(initial?.strokes ?? []);
  const [color, setColor] = useState(CHALK_COLORS[0].value);
  const [width, setWidth] = useState(PEN_WIDTHS[1]);
  const [eraser, setEraser] = useState(false);
  const [open, setOpen] = useState(!!initial); // editing an existing piece: open straight away
  const [fontReady, setFontReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const drawing = useRef<Stroke | null>(null);

  const empty = mode === 'text' ? text.trim() === '' : !hasInk(strokes);

  useEffect(() => {
    void loadHandFont().then(setFontReady);
  }, []);

  // Esc cancels; Enter submits in drawing mode too (the text box handles its own Enter, see onTextKey)
  const submitRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !e.isComposing) {
        e.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  // redraw the pad whenever the strokes change (or it becomes visible)
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || mode !== 'draw') return;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(r.width * dpr)) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    drawStrokes(g, strokes, c.width, c.height);
  }, [strokes, mode, open]);

  useEffect(() => {
    if (open && mode === 'text') textRef.current?.focus();
  }, [open, mode]);

  const submit = () => {
    if (empty) return;
    onSubmit({ mode, text: text.replace(/\s+$/, ''), strokes });
  };
  submitRef.current = submit;

  const onTextKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    setOpen(true);
    if (e.key !== 'Enter') return;
    // an IME (Chinese input) uses Enter to confirm its candidate: never submit while composing
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.shiftKey) return; // Shift+Enter = new line
    e.preventDefault();
    submit();
  };

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setOpen(true);
    const s: Stroke = { kind: eraser ? 'eraser' : 'pen', color, width: eraser ? ERASER_WIDTH : width, pts: [pos(e)] };
    drawing.current = s;
    setStrokes((ss) => [...ss, s]);
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = drawing.current;
    if (!s) return;
    const p = pos(e);
    const l = s.pts[s.pts.length - 1];
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 0.002) return;
    s.pts.push(p);
    setStrokes((ss) => [...ss.slice(0, -1), { ...s }]);
  };
  const up = () => {
    drawing.current = null;
  };

  const undo = () => setStrokes((ss) => ss.slice(0, -1));
  const clear = () => hasInk(strokes) && setStrokes((ss) => [...ss, { kind: 'clear', color: '', width: 0, pts: [] }]);

  return (
    <div className="ib-root">
      <div
        className={`ib-book ${open ? 'is-open' : ''}`}
        // touch screens have no hover: a tap on the cover opens it
        onClick={() => setOpen(true)}
      >
        <div className="ib-page" onPointerDown={() => setOpen(true)}>
          <div className="ib-head">
            <p>写在{boardName}上</p>
            <div className="ib-tabs" role="tablist">
              <button className={`ib-tab ${mode === 'text' ? 'on' : ''}`} onClick={() => setMode('text')} role="tab" aria-selected={mode === 'text'}>
                打字
              </button>
              <button className={`ib-tab ${mode === 'draw' ? 'on' : ''}`} onClick={() => setMode('draw')} role="tab" aria-selected={mode === 'draw'}>
                手绘
              </button>
            </div>
          </div>
          <div className="ib-pad" style={{ aspectRatio: `${aspect}` }}>
            {mode === 'text' ? (
              <textarea
                ref={textRef}
                value={text}
                placeholder="写下你的想法…（Enter 提交，Shift+Enter 换行）"
                style={{ fontFamily: fontReady ? handFont() : undefined }}
                onChange={(e) => {
                  setText(e.target.value);
                  setOpen(true);
                }}
                onKeyDown={onTextKey}
              />
            ) : (
              <canvas ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            )}
          </div>
          {mode === 'draw' ? (
            <div className="ib-tools">
              {PEN_WIDTHS.map((w, i) => (
                <button key={w} className={`ib-tool ${!eraser && width === w ? 'on' : ''}`} title={['细', '中', '粗'][i]} onClick={() => { setWidth(w); setEraser(false); }}>
                  <span className="ib-dot" style={{ width: 4 + i * 5, height: 4 + i * 5 }} />
                </button>
              ))}
              <span className="ib-sep" />
              {CHALK_COLORS.map((c) => (
                <button key={c.value} className={`ib-tool ${!eraser && color === c.value ? 'on' : ''}`} title={c.name} onClick={() => { setColor(c.value); setEraser(false); }}>
                  <span className="ib-swatch" style={{ background: c.value }} />
                </button>
              ))}
              <span className="ib-sep" />
              <button className={`ib-tool ${eraser ? 'on' : ''}`} onClick={() => setEraser((v) => !v)}>橡皮</button>
              <button className="ib-tool" onClick={undo} disabled={strokes.length === 0}>撤销</button>
              <button className="ib-tool" onClick={clear}>清空</button>
            </div>
          ) : (
            <div className="ib-hint">会以粉笔手写字（志莽行书）写到黑板上，支持中文、英文和多行。</div>
          )}
          <div className="ib-actions">
            <button className="ib-btn" onClick={onCancel}>取消（Esc）</button>
            {initial && (
              <button className="ib-btn danger" onClick={onErase}>
                擦除我的内容
              </button>
            )}
            <span className="grow" />
            <button className="ib-btn primary" onClick={submit} disabled={empty} title={empty ? '还没有内容' : '提交到黑板'}>
              提交{mode === 'text' ? '（Enter）' : ''}
            </button>
          </div>
        </div>
        <div className="ib-cover">
          <p>Show your idea</p>
        </div>
      </div>
    </div>
  );
}
