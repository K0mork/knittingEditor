import { useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { EditorAnalytics } from '../analytics';
import { usePanelFocus } from './hooks';
import type { EditorPanel } from './useEditorController';

export interface EditorPanelOptions {
  analytics: EditorAnalytics;
}

export interface EditorPanelState {
  panel: EditorPanel | undefined;
  panelRef: RefObject<HTMLElement | null>;
  setPanel: Dispatch<SetStateAction<EditorPanel | undefined>>;
  togglePanel: (nextPanel: EditorPanel) => void;
  closePanel: () => void;
}

/** 開いているパネルと、ドロワーの開閉に合わせたフォーカスの移動を扱う。 */
export function useEditorPanel({ analytics }: EditorPanelOptions): EditorPanelState {
  const [panel, setPanel] = useState<EditorPanel>();
  const { panelRef, rememberTrigger } = usePanelFocus<HTMLElement>(panel !== undefined);

  const togglePanel = (nextPanel: EditorPanel) => {
    const opening = panel !== nextPanel;
    if (opening) rememberTrigger();
    setPanel(opening ? nextPanel : undefined);
    if (opening) analytics.track('feature_opened', { feature_name: nextPanel });
  };
  const closePanel = () => setPanel(undefined);

  return { panel, panelRef, setPanel, togglePanel, closePanel };
}
