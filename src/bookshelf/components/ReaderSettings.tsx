// Reader settings panel: mode, theme, font, size, line height, paragraph spacing, and margins.
// Every control is a plain button or select, so it works with the keyboard and screen readers.

import { Minus, Plus } from 'lucide-react';
import { adjustFontSize } from '../preferences';
import type { ReaderFont, ReaderMargin, ReaderMode, ReaderPreferences, ReaderTheme } from '../types';

type Props = { prefs: ReaderPreferences; onChange: (patch: Partial<ReaderPreferences>) => void; showMode: boolean };

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="rdr-setting">
      <span className="rdr-setting-label">{label}</span>
      <div className="rdr-segmented" role="group" aria-label={label}>
        {options.map(option => (
          <button key={option.value} type="button" className={option.value === value ? 'active' : ''} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const THEMES: readonly { value: ReaderTheme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'sepia', label: 'Sepia' },
];
const FONTS: readonly { value: ReaderFont; label: string }[] = [
  { value: 'serif', label: 'Serif' },
  { value: 'sans', label: 'Sans' },
];
const MARGINS: readonly { value: ReaderMargin; label: string }[] = [
  { value: 'narrow', label: 'Narrow' },
  { value: 'medium', label: 'Medium' },
  { value: 'wide', label: 'Wide' },
];
const MODES: readonly { value: ReaderMode; label: string }[] = [
  { value: 'slide', label: 'Slide' },
  { value: 'scroll', label: 'Scroll' },
];
const LINE_HEIGHTS = [1.3, 1.6, 1.9, 2.2];
const PARAGRAPH_SPACING = [0, 0.6, 1.2];

export function ReaderSettings({ prefs, onChange, showMode }: Props) {
  return (
    <div className="rdr-settings">
      {showMode && <Segmented label="Reading mode" value={prefs.mode} options={MODES} onChange={mode => onChange({ mode })} />}
      <Segmented label="Theme" value={prefs.theme} options={THEMES} onChange={theme => onChange({ theme })} />
      <Segmented label="Font" value={prefs.font} options={FONTS} onChange={font => onChange({ font })} />
      <div className="rdr-setting">
        <span className="rdr-setting-label" id="rdr-size-label">Text size</span>
        <div className="rdr-stepper" role="group" aria-labelledby="rdr-size-label">
          <button type="button" aria-label="Smaller text" disabled={prefs.fontSize <= 12} onClick={() => onChange({ fontSize: adjustFontSize(prefs.fontSize, -1) })}><Minus size={14} /></button>
          <output>{prefs.fontSize}px</output>
          <button type="button" aria-label="Larger text" disabled={prefs.fontSize >= 32} onClick={() => onChange({ fontSize: adjustFontSize(prefs.fontSize, 1) })}><Plus size={14} /></button>
        </div>
      </div>
      <label className="rdr-setting">
        <span className="rdr-setting-label">Line height</span>
        <select value={prefs.lineHeight} onChange={event => onChange({ lineHeight: Number(event.target.value) })}>
          {LINE_HEIGHTS.map(value => <option key={value} value={value}>{value.toFixed(1)}</option>)}
        </select>
      </label>
      <label className="rdr-setting">
        <span className="rdr-setting-label">Paragraph spacing</span>
        <select value={prefs.paragraphSpacing} onChange={event => onChange({ paragraphSpacing: Number(event.target.value) })}>
          {PARAGRAPH_SPACING.map(value => <option key={value} value={value}>{value === 0 ? 'None' : `${value.toFixed(1)} em`}</option>)}
        </select>
      </label>
      <Segmented label="Margins" value={prefs.margin} options={MARGINS} onChange={margin => onChange({ margin })} />
    </div>
  );
}
