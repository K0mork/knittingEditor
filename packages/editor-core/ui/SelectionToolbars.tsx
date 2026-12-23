import type { ReactElement } from 'react';
import { useInputEnvironment } from './inputEnvironment';

export interface PasteToolbarProps {
  onCancel: () => void;
}

/** 貼付中の操作を案内し、貼付をやめるボタンを出す。 */
export function PasteToolbar({ onCancel }: PasteToolbarProps): ReactElement {
  const { pointer } = useInputEnvironment();
  return <div className="selection-actions paste-actions" role="toolbar" aria-label="貼付の操作">
    <span>貼付中：左上にするマスを{pointer === 'touch' ? 'タップ' : 'クリック'}</span>
    <button onClick={onCancel}>やめる</button>
  </div>;
}

export interface SelectionToolbarProps {
  onCopy: () => void;
  onSaveSelectionAsBlock: () => void;
  onErase: () => void;
  onCancel: () => void;
}

/** 選択範囲に対するコピー・ブロック保存・消去・キャンセルを並べる。 */
export function SelectionToolbar({ onCopy, onSaveSelectionAsBlock, onErase, onCancel }: SelectionToolbarProps): ReactElement {
  return <div className="selection-actions" role="toolbar" aria-label="選択範囲の操作">
    <button className="primary" onClick={onCopy}>コピー</button>
    {/* ブロックとして残せることを、選んだその場で見せる。「保存」だけでは編み図の保存と紛れるので、読み上げでは補う。 */}
    <button aria-label="選択範囲をブロックに保存" onClick={onSaveSelectionAsBlock}>保存</button>
    <button aria-label="選択範囲を消去" onClick={onErase}>消去</button>
    <button onClick={onCancel}>キャンセル</button>
  </div>;
}
