import type { ReactElement, ReactNode, RefObject } from 'react';
import { EDITOR_PANEL_TITLES, type EditorPanel } from './useEditorController';

export interface EditorDrawerProps {
  panel: EditorPanel;
  panelRef: RefObject<HTMLElement | null>;
  headingTools?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/** 編み図・盤面設定・ブロック・出力の各パネルを入れるドロワーの枠を表示する。 */
export function EditorDrawer({ panel, panelRef, headingTools, onClose, children }: EditorDrawerProps): ReactElement {
  return <aside ref={panelRef} id="app-drawer" className="drawer" aria-labelledby="app-drawer-title">
    <div className="drawer-heading">
      <h2 id="app-drawer-title" tabIndex={-1}>{EDITOR_PANEL_TITLES[panel]}</h2>
      {headingTools}
      <button onClick={onClose}>閉じる</button>
    </div>
    {children}
  </aside>;
}
