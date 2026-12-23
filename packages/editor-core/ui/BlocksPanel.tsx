import type { ReactElement } from 'react';
import type { PatternBlock, Rect } from '../model/Board';

export interface BlocksPanelProps {
  selection: Rect | undefined;
  blocks: PatternBlock[];
  onCopySelection: () => void;
  onSaveSelectionAsBlock: () => void;
  onStartSelecting: () => void;
  onChoosePasteBlock: (block: PatternBlock) => void;
  onRemoveBlock: (block: PatternBlock) => void;
}

/** 保存済みブロックの一覧と、選択範囲をブロックとして残す操作。 */
export function BlocksPanel({ selection, blocks, onCopySelection, onSaveSelectionAsBlock, onStartSelecting, onChoosePasteBlock, onRemoveBlock }: BlocksPanelProps): ReactElement {
  return <>
    <div className="panel-actions">
      {selection
        ? <><button className="primary" onClick={onCopySelection}>保存せずコピーして貼付</button><button onClick={onSaveSelectionAsBlock}>選択範囲をブロック保存</button></>
        : <button onClick={onStartSelecting}>盤面で範囲を選択</button>}
    </div>
    <div className="block-list">{blocks.length === 0 && <p>保存済みブロックはありません。</p>}{blocks.map((block) => <div key={block.id}><button onClick={() => onChoosePasteBlock(block)}>{block.name}<small>{block.rows}段×{block.cols}目</small></button><button onClick={() => onRemoveBlock(block)}>削除</button></div>)}</div>
  </>;
}
