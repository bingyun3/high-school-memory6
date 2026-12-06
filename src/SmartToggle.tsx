/*
 * From Uiverse.io by Type-Delta - https://uiverse.io/Type-Delta/smart-fox-47
 * MIT License, Copyright (c) Type-Delta
 *
 * Adapted to React for the wall-switch panel: class names are prefixed (hs-toggle…) and the SVG mask id
 * is unique per instance. Look and animations are unchanged. As in the original, "checked" is the
 * crossed-out state, so a switch that is ON shows the free ball and OFF shows the slashed one.
 */
import { type CSSProperties, useId } from 'react';

const offset = (x: string, appear?: string) => ({ '--_toCenterXOffset': x, ...(appear ? { '--_appearOffset': appear } : {}) }) as CSSProperties;

interface Props {
  /** true = switched on (ball free), false = off (ball centred, slashed) */
  on: boolean;
  onToggle: () => void;
  label: string;
}

export function SmartToggle({ on, onToggle, label }: Props) {
  const id = useId();
  const mask = `hs-toggle-mask-${id.replace(/:/g, '')}`;
  return (
    <label className="hs-toggle hs-toggle-btn" htmlFor={id} title={label}>
      <input
        className="hs-toggle-input"
        id={id}
        type="checkbox"
        aria-label={label}
        checked={!on}
        onChange={(e) => {
          onToggle();
          e.currentTarget.blur(); // keep keyboard input (E / F / WASD) going to the game
        }}
      />
      <svg strokeWidth="0" stroke="currentColor" fill="currentColor" viewBox="0 0 18 18" height="18" width="18">
        <mask id={mask}>
          <rect fill="white" height="18" width="18" />
          <rect fill="black" style={{ rotate: '30deg' }} height="16" width="4.1" y="-5" x="9.807" className="line" />
        </mask>
        <rect style={{ rotate: '30deg' }} height="13" width="1.3" y="-3.3" x="11.3" className="line" />
        <g mask={`url(#${mask})`}>
          <circle style={offset('5.76px', '-.1s')} fill="none" strokeWidth=".1" r="2.95" cy="9" cx="3.24" className="ballTrace" />
          <circle style={offset('3px', '.02s')} fill="none" strokeWidth=".2" r="2.9" cy="9" cx="6" className="ballTrace" />
          <circle style={offset('0px', '.07s')} fill="none" strokeWidth=".3" r="2.8" cy="9" cx="9" className="ballTrace" />
          <circle style={offset('-2.75px', '.13s')} fill="none" strokeWidth=".4" r="2.75" cy="9" cx="11.75" className="ballTrace" />
          <circle style={offset('-5.7px')} r="3" cy="9" cx="14.7" className="ball" />
        </g>
      </svg>
    </label>
  );
}
