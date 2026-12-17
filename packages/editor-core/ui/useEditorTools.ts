import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import type { EditorAnalytics } from '../analytics';
import type { CanvasMode } from '../canvas/BoardCanvas';
import type { PatternBlock, Rect } from '../model/Board';
import { STITCHES, type StitchDefinition } from '../stitches/catalog';

export interface EditorToolsOptions {
  analytics: EditorAnalytics;
}

export interface EditorTools {
  selectedStitch: string;
  stitchPickerOpen: boolean;
  setStitchPickerOpen: Dispatch<SetStateAction<boolean>>;
  selectedColor: string;
  setSelectedColor: Dispatch<SetStateAction<string>>;
  colorPickerOpen: boolean;
  setColorPickerOpen: Dispatch<SetStateAction<boolean>>;
  mode: CanvasMode;
  setMode: Dispatch<SetStateAction<CanvasMode>>;
  selection: Rect | undefined;
  setSelection: Dispatch<SetStateAction<Rect | undefined>>;
  pasteBlock: PatternBlock | undefined;
  copiedBlock: PatternBlock | undefined;
  chooseMode: (nextMode: CanvasMode) => void;
  clearSelection: () => void;
  selectStitch: (key: string) => void;
  selectColor: (color: string) => void;
  startPaste: (block: PatternBlock) => void;
  currentStitch: StitchDefinition;
}

/** 描く・消す・範囲・貼付の道具と、選んだ記号・色・範囲・貼付するブロックを扱う。 */
export function useEditorTools({ analytics }: EditorToolsOptions): EditorTools {
  const [selectedStitch, setSelectedStitch] = useState('knit');
  const [stitchPickerOpen, setStitchPickerOpen] = useState(false);
  const [selectedColor, setSelectedColor] = useState('#d33c32');
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [mode, setMode] = useState<CanvasMode>('draw');
  const [selection, setSelection] = useState<Rect>();
  const [pasteBlock, setPasteBlock] = useState<PatternBlock>();
  const [copiedBlock, setCopiedBlock] = useState<PatternBlock>();

  const chooseMode = (nextMode: CanvasMode) => { setMode(nextMode); setSelection(undefined); };
  /** 「キャンセル」。保存・消去のあとと同じく、範囲選択のまま選択だけを外す。 */
  const clearSelection = () => { setSelection(undefined); };

  const selectStitch = (key: string) => {
    setSelectedStitch(key);
    setMode('draw');
    setSelection(undefined);
    setStitchPickerOpen(false);
    analytics.track('stitch_selected', { stitch_key: key });
  };

  /** 使っている色の一覧から選んだとき。記号を選んだときと同じく、そのまま描けるようにする。 */
  const selectColor = (color: string) => {
    setSelectedColor(color);
    setMode('draw');
    setSelection(undefined);
    setColorPickerOpen(false);
  };

  const startPaste = useCallback((block: PatternBlock) => {
    setCopiedBlock(block);
    setPasteBlock(block);
    setMode('paste');
    setSelection(undefined);
  }, []);

  const currentStitch: StitchDefinition = useMemo(
    () => STITCHES.find((item) => item.key === selectedStitch) ?? STITCHES[0],
    [selectedStitch],
  );

  return {
    selectedStitch, stitchPickerOpen, setStitchPickerOpen,
    selectedColor, setSelectedColor, selectColor, colorPickerOpen, setColorPickerOpen,
    mode, setMode, selection, setSelection,
    pasteBlock, copiedBlock, chooseMode, clearSelection, selectStitch, startPaste, currentStitch,
  };
}
