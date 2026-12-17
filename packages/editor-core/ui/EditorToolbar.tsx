import type { MouseEvent, ReactElement } from 'react';
import type { CanvasMode } from '../canvas/BoardCanvas';
import { parseColor, type PatternBlock } from '../model/Board';
import { describeColor } from '../model/usedColors';
import type { StitchDefinition } from '../stitches/catalog';

const MODE_BUTTONS: Array<{ mode: CanvasMode; label: string }> = [
  { mode: 'draw', label: '描く' },
  { mode: 'erase', label: '消す' },
  { mode: 'select', label: '範囲' },
  { mode: 'line', label: '線' },
];

/**
 * 選択ダイアログを開く。SafariなどWebKitはクリックしたボタンへフォーカスを移さないので、
 * 明示的にフォーカスし、ダイアログを閉じたときの戻り先にする。
 */
function openPicker(event: MouseEvent<HTMLButtonElement>, setOpen: (open: boolean) => void) {
  event.currentTarget.focus();
  setOpen(true);
}

export interface EditorToolbarProps {
  selectedColor: string;
  colorPickerOpen: boolean;
  onColorPickerOpenChange: (open: boolean) => void;
  currentStitch: StitchDefinition;
  stitchPickerOpen: boolean;
  onStitchPickerOpenChange: (open: boolean) => void;
  mode: CanvasMode;
  onChooseMode: (mode: CanvasMode) => void;
  copiedBlock: PatternBlock | undefined;
  onStartPaste: (block: PatternBlock) => void;
}

/** 色・記号・描画モードの選択と、コピーしたブロックの貼付を並べる。 */
export function EditorToolbar({
  selectedColor, colorPickerOpen, onColorPickerOpenChange, currentStitch, stitchPickerOpen, onStitchPickerOpenChange,
  mode, onChooseMode, copiedBlock, onStartPaste,
}: EditorToolbarProps): ReactElement {
  const modeButton = (target: CanvasMode, label: string, onClick: () => void) => <button key={target} className={mode === target ? 'active' : ''} aria-pressed={mode === target} onClick={onClick}>{label}</button>;
  return <section className={copiedBlock ? 'primary-tools has-paste' : 'primary-tools'} aria-label="編集ツール">
    <button className="color-tool" aria-label={`記号の色を選ぶ（現在：${describeColor(parseColor(selectedColor))} ${selectedColor}）`} aria-haspopup="dialog" aria-expanded={colorPickerOpen} onClick={(event) => openPicker(event, onColorPickerOpenChange)}>
      <span>色</span>
      <span className="color-tool-swatch" aria-hidden="true" style={{ backgroundColor: selectedColor }} />
    </button>
    <button className="stitch-tool" aria-label="編み目記号を選ぶ" aria-describedby="current-stitch-name" aria-haspopup="dialog" aria-expanded={stitchPickerOpen} onClick={(event) => openPicker(event, onStitchPickerOpenChange)}>
      <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: currentStitch.svg }} />
      <span id="current-stitch-name" className="stitch-tool-name">{currentStitch.name}</span>
      <span className="stitch-tool-chevron" aria-hidden="true">⌄</span>
    </button>
    {MODE_BUTTONS.map((item) => modeButton(item.mode, item.label, () => onChooseMode(item.mode)))}
    {copiedBlock && modeButton('paste', '貼付', () => onStartPaste(copiedBlock))}
  </section>;
}
