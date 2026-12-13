import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type MouseEventHandler, type ReactNode } from 'react';
import { BoardCanvas, type CanvasMode } from '../canvas/BoardCanvas';
import { parseColor } from '../model/Board';
import { describeColor } from '../model/usedColors';
import { ColorPicker } from './ColorPicker';
import { ExportControls } from './ExportControls';
import { GridControls } from './GridControls';
import { DocumentList } from './DocumentList';
import { gestureHintText, historyTitles, useInputEnvironment } from './inputEnvironment';
import { StitchPicker } from './StitchPicker';
import { BackupReminderBar } from './BackupReminderBar';
import { backupStatusText } from '../state/backupReminder';
import { EDITOR_PANEL_TITLES, type EditorController, type EditorPanel } from './useEditorController';

export interface EditorViewProps {
  editor: EditorController;
  /**
   * ヘッダーの題字。見出しと編み図名はホストが組み立てる。
   * `documentStatus`は編み図名と保存状態で、`aria-live`の要素の中へ置く。
   */
  renderTitle: (documentStatus: ReactNode) => ReactNode;
  /** 使い方ページへのリンクを押したとき。両ホストで移動前に保留中の保存を確認する。 */
  onGuideClick?: MouseEventHandler<HTMLAnchorElement>;
  /** 復元ボタン。`true`を返すと処理済みとみなし、ファイル選択を開かない。 */
  requestRestore?: () => boolean;
  /** 端末内データが消える条件はWeb版とiOS版で違うので、案内文だけ差し替える。 */
  backupNote: ReactNode;
  /**
   * 「編み図」パネルの一覧の後ろに置く案内。段落（`<p>`）で渡す。
   * Web版はテンプレート・アプリ・プライバシーポリシーへのリンクを渡し、iOS版は何も渡さない。
   */
  documentsNote?: ReactNode;
  /**
   * 盤面の上の段に出すホストの案内。書き出しの勧めと同じ段を使い、渡している間は勧めを出さない。
   * 勧めと同じく、保存失敗の警告・開いているパネル・処理中の表示があるときは出さない。
   * Web版はiPhone・iPadでアプリの案内を渡し、iOS版は渡さない。
   */
  notice?: ReactNode;
  /** 盤面の上に重ねる環境固有の要素。iOS版のアプリ内ダイアログなど。 */
  children?: ReactNode;
}

const MODE_BUTTONS: Array<{ mode: CanvasMode; label: string }> = [
  { mode: 'draw', label: '描く' },
  { mode: 'erase', label: '消す' },
  { mode: 'select', label: '範囲' },
  { mode: 'line', label: '線' },
];

const ACTION_BAR_PANELS: Array<{ panel: EditorPanel; label: string }> = [
  { panel: 'grid', label: '盤面' },
  { panel: 'blocks', label: 'ブロック' },
  { panel: 'export', label: '出力' },
];

/**
 * 選択ダイアログを開く。SafariなどWebKitはクリックしたボタンへフォーカスを移さないので、
 * 明示的にフォーカスし、ダイアログを閉じたときの戻り先にする。
 */
function openPicker(event: MouseEvent<HTMLButtonElement>, setOpen: (open: boolean) => void) {
  event.currentTarget.focus();
  setOpen(true);
}

/** 元に戻す・やり直すの矢印。文字の↶↷は書体によって細く小さく見えるので描く。 */
function HistoryIcon({ direction }: { direction: 'undo' | 'redo' }) {
  return <svg className="history-icon" viewBox="0 0 24 24" aria-hidden="true" style={direction === 'redo' ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>;
}

/** 操作のヒントを出しておく時間。盤面の下の段を隠すので、読み終えたころに消す。 */
export const GESTURE_HINT_DURATION_MS = 10_000;

/** 盤面の右下に出す操作のヒント。開いてから`GESTURE_HINT_DURATION_MS`で消える。 */
function GestureHint({ pointerZoomGesture, mode }: { mode: CanvasMode; pointerZoomGesture?: 'pinch' }) {
  const environment = useInputEnvironment();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), GESTURE_HINT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className={visible ? 'gesture-hint' : 'gesture-hint is-hidden'} aria-hidden={!visible || undefined}>{gestureHintText(mode, environment, pointerZoomGesture)}</div>;
}

/**
 * ヘッダーの実測高さをCSS変数へ、ルートの文字サイズを`data-large-text`へ反映する。
 * Dynamic Typeの変更・回転・長い編み図名ではヘッダーの高さが変わるので、ResizeObserverで測り直す。
 * ResizeObserverが無い環境では`resize`だけで追従する。戻り値は後片付け。
 */
export function watchHeaderLayout(header: HTMLElement, shell: HTMLElement) {
  const update = () => {
    const height = header.getBoundingClientRect().height;
    if (height > 0) shell.style.setProperty('--app-header-height', `${height}px`);
    // iOSのDynamic Typeで本文が21px以上（xxL以上）になったら、折り返しや横スクロールの
    // レイアウトに切り替える。既定の16px/17pxではorigin/mainと同じ見た目にする。
    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (rootFontSize >= 21) shell.dataset.largeText = '';
    else delete shell.dataset.largeText;
  };
  update();
  window.addEventListener('resize', update);
  if (typeof ResizeObserver === 'undefined') {
    return () => window.removeEventListener('resize', update);
  }
  const observer = new ResizeObserver(update);
  observer.observe(header);
  return () => {
    window.removeEventListener('resize', update);
    observer.disconnect();
  };
}

/** 編集画面の組み立て。Web版とiOS版で共通。 */
export function EditorView({ editor, renderTitle, onGuideClick, requestRestore, backupNote, documentsNote, notice, children }: EditorViewProps) {
  const { session, mode, panel, selection, copiedBlock } = editor;
  const history = historyTitles(useInputEnvironment());
  const { board, activeDocument, dirty } = session;
  const headerRef = useRef<HTMLElement>(null);
  const editorShown = Boolean(board && activeDocument);
  /*
   * ヘッダーの実際の高さをCSS変数に入れる。広い画面のパネル（`.drawer`）はヘッダーの下に
   * 置くので、Dynamic Typeでヘッダーが伸びても「使い方」「編み図」を覆わない。
   * 文字サイズの変更や回転でも高さが変わるため、ResizeObserverと`resize`で測り直す。
   * 同時にルートの文字サイズを読み、iOSのDynamic Typeが21px以上（xxL以上）なら
   * `data-large-text`を付ける。既定の16px/17pxではorigin/mainと同じ見た目を保つ。
   */
  useLayoutEffect(() => {
    const header = headerRef.current;
    const shell = header?.parentElement;
    if (!header || !shell) return;
    return watchHeaderLayout(header, shell);
  }, [editorShown]);
  if (editor.initializationError) return <main className="loading" role="alert">編み図を読み込めませんでした：{editor.initializationError}<button onClick={() => window.location.reload()}>再読み込み</button></main>;
  if (!board || !activeDocument) return <main className="loading">編み図を読み込んでいます…</main>;

  const saveStatus = dirty ? (session.saveFailed ? '保存失敗' : '保存中') : '保存済み';
  /*
   * 編み図名だけを`app-document-name-text`に入れ、2行クランプはこの要素にだけ掛ける。
   * 保存状態はクランプの外に置き、長い名前＋大きな文字でも「保存中」「保存失敗」を隠さない。
   * 読み上げ用の「、保存中」は従来どおり名前と同じ要素の中に残す。
   */
  const documentStatus = <>
    <span className="app-document-name-text">{activeDocument.name}</span>
    <span className="app-document-status" aria-hidden="true">{dirty ? (session.saveFailed ? '（保存失敗）' : '（保存中…）') : ''}</span>
    <span className="visually-hidden">、{saveStatus}</span>
  </>;
  // 盤面の上の段は1つだけ出す。保存の失敗、ホストの案内、書き出しの勧めの順に優先する。
  // 案内と勧めは、ドロワーや処理中の表示と重なるときは出さない。
  const noticeRowFree = !editor.backupReminder.saveFailureShown && !panel && !editor.busy;
  const modeButton = (target: CanvasMode, label: string, onClick: () => void) => <button key={target} className={mode === target ? 'active' : ''} aria-pressed={mode === target} onClick={onClick}>{label}</button>;

  return <div className="app-shell">
    <header ref={headerRef} className="app-header">
      {renderTitle(documentStatus)}
      <div className="header-actions">
        <a className="header-guide" href="/guide/" onClick={onGuideClick}>使い方</a>
        <button className="header-document" aria-controls="app-drawer" aria-expanded={panel === 'documents'} onClick={() => editor.togglePanel('documents')}>編み図</button>
      </div>
    </header>

    <main className="workspace">
      <section className={copiedBlock ? 'primary-tools has-paste' : 'primary-tools'} aria-label="編集ツール">
        <button className="color-tool" aria-label={`記号の色を選ぶ（現在：${describeColor(parseColor(editor.selectedColor))} ${editor.selectedColor}）`} aria-haspopup="dialog" aria-expanded={editor.colorPickerOpen} onClick={(event) => openPicker(event, editor.setColorPickerOpen)}>
          <span>色</span>
          <span className="color-tool-swatch" aria-hidden="true" style={{ backgroundColor: editor.selectedColor }} />
        </button>
        <button className="stitch-tool" aria-label="編み目記号を選ぶ" aria-describedby="current-stitch-name" aria-haspopup="dialog" aria-expanded={editor.stitchPickerOpen} onClick={(event) => openPicker(event, editor.setStitchPickerOpen)}>
          <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: editor.currentStitch.svg }} />
          <span id="current-stitch-name" className="stitch-tool-name">{editor.currentStitch.name}</span>
          <span className="stitch-tool-chevron" aria-hidden="true">⌄</span>
        </button>
        {MODE_BUTTONS.map((item) => modeButton(item.mode, item.label, () => editor.chooseMode(item.mode)))}
        {copiedBlock && modeButton('paste', '貼付', () => editor.startPaste(copiedBlock))}
      </section>

      {editor.colorPickerOpen && <ColorPicker
        board={board}
        revision={session.revision}
        selectedColor={editor.selectedColor}
        onSelect={editor.selectColor}
        onChange={editor.setSelectedColor}
        onClose={() => editor.setColorPickerOpen(false)}
      />}

      {editor.stitchPickerOpen && <StitchPicker
        selectedStitch={editor.selectedStitch}
        onClose={() => editor.setStitchPickerOpen(false)}
        onSelect={editor.selectStitch}
      />}

      {mode === 'paste' && <div className="selection-actions paste-actions" role="toolbar" aria-label="貼付の操作">
        <span>貼付中：左上にするマスをタップ</span>
        <button onClick={() => editor.chooseMode('draw')}>やめる</button>
      </div>}

      {selection && <div className="selection-actions" role="toolbar" aria-label="選択範囲の操作">
        <button className="primary" onClick={editor.copySelection}>コピー</button>
        {/* ブロックとして残せることを、選んだその場で見せる。「保存」だけでは編み図の保存と紛れるので、読み上げでは補う。 */}
        <button aria-label="選択範囲をブロックに保存" onClick={() => void editor.saveSelectionAsBlock()}>保存</button>
        <button aria-label="選択範囲を消去" onClick={editor.eraseSelection}>消去</button>
        <button onClick={editor.clearSelection}>キャンセル</button>
      </div>}

      {/* 保存の失敗は勧めと同じ段に出し、勧めより優先する。どちらも手を止めたときだけ出し入れする。 */}
      {editor.backupReminder.saveFailureShown && <section className="backup-reminder" aria-label="保存の失敗">
        <p role="alert">端末内への保存に失敗しています。「出力」から.knitのバックアップを書き出してください。</p>
      </section>}
      {noticeRowFree && notice}
      {noticeRowFree && !notice && editor.backupReminder.kind && <BackupReminderBar kind={editor.backupReminder.kind}
        lastBackupAt={editor.backupReminder.lastBackupAt} onBackup={() => void editor.backup(false)} onSnooze={editor.backupReminder.snooze} />}

      <section className="canvas-wrap">
        <BoardCanvas zoomRef={editor.boardZoomRef} board={board} background={session.backgroundColor} revision={session.revision} stitchKey={editor.selectedStitch} color={editor.selectedColor} mode={mode}
          selection={selection} pasteBlock={editor.pasteBlock} onChange={editor.strokeChanged} onEditEnd={editor.commitStroke} onSelectionChange={editor.setSelection} onPasteComplete={editor.handlePasteComplete} />
        <GestureHint mode={mode} pointerZoomGesture={editor.pointerZoomGesture} />
      </section>

      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{editor.modeLabel}モード。{selection ? '選択範囲あり' : '選択範囲なし'}</p>

      <nav className="action-bar" aria-label="操作メニュー">
        {ACTION_BAR_PANELS.map((item) => <button key={item.panel} aria-controls="app-drawer" aria-expanded={panel === item.panel} onClick={() => editor.togglePanel(item.panel)}>{item.label}</button>)}
        {/* 上の道具列は狭い画面で余白が無いので、親指の届く操作メニューに置く。盤面には重ねない。 */}
        <div className={panel === 'grid' ? 'history-tools grid-panel-open' : 'history-tools'} role="group" aria-label="編集履歴">
          <button aria-label="元に戻す" title={history.undo} disabled={!session.canUndo} onClick={editor.undo}><HistoryIcon direction="undo" /><span className="history-label" aria-hidden="true">戻す</span></button>
          <button aria-label="やり直す" title={history.redo} disabled={!session.canRedo} onClick={editor.redo}><HistoryIcon direction="redo" /><span className="history-label" aria-hidden="true">やり直す</span></button>
        </div>
      </nav>
    </main>

    {panel && <aside ref={editor.panelRef} id="app-drawer" className="drawer" aria-labelledby="app-drawer-title">
      <div className="drawer-heading">
        <h2 id="app-drawer-title" tabIndex={-1}>{EDITOR_PANEL_TITLES[panel]}</h2>
        {panel === 'grid' && <div className="history-tools" role="group" aria-label="編集履歴">
          <button aria-label="元に戻す" title={history.undo} disabled={!session.canUndo} onClick={editor.undo}><HistoryIcon direction="undo" /></button>
          <button aria-label="やり直す" title={history.redo} disabled={!session.canRedo} onClick={editor.redo}><HistoryIcon direction="redo" /></button>
        </div>}
        <button onClick={editor.closePanel}>閉じる</button>
      </div>
      {panel === 'documents' && <>
        <button className="primary" onClick={() => void editor.createNewDocument()}>新しい編み図</button>
        <DocumentList documents={session.documents} activeId={activeDocument.id}
          onOpen={(document) => void editor.switchDocument(document)} onRename={(document) => void editor.renameChart(document)}
          onDuplicate={(document) => void editor.duplicateChart(document)} onDelete={(document) => void editor.deleteChart(document)}
          onDeleteMany={(documents) => void editor.deleteCharts(documents)} />
        {documentsNote && <div className="documents-note">{documentsNote}</div>}
      </>}
      {panel === 'grid' && <GridControls board={board} backgroundColor={session.backgroundColor} onBackgroundColorChange={session.setBackgroundColor} changed={editor.changed} askText={editor.askText} askConfirm={editor.askConfirm} notify={editor.notify} />}
      {panel === 'blocks' && <>
        {selection && <><button className="primary" onClick={editor.copySelection}>保存せずコピーして貼付</button><button onClick={() => void editor.saveSelectionAsBlock()}>選択範囲をブロック保存</button></>}
        {!selection && <button onClick={editor.startSelecting}>盤面で範囲を選択</button>}
        <div className="block-list">{session.blocks.length === 0 && <p>保存済みブロックはありません。</p>}{session.blocks.map((block) => <div key={block.id}><button onClick={() => editor.choosePasteBlock(block)}>{block.name}<small>{block.rows}段×{block.cols}目</small></button><button onClick={() => void editor.removeBlock(block)}>削除</button></div>)}</div>
      </>}
      {panel === 'export' && <ExportControls board={board} revision={session.revision} onPng={editor.runPngExport} onPdf={editor.runPdfExport} onBackup={editor.backup}
        onRestore={() => { if (!requestRestore?.()) editor.fileInputRef.current?.click(); }}
        backupStatus={editor.backupReminder.loaded ? backupStatusText(editor.backupReminder.lastBackupAt) : undefined}
        backupNote={backupNote} />}
    </aside>}

    {/* Safariでは未登録の独自拡張子が選択できなくなるため、形式は復元処理で検証する。 */}
    <input ref={editor.fileInputRef} hidden type="file" onChange={(event) => { void editor.restore(event.target.files?.[0]); event.target.value = ''; }} />
    {children}
    {editor.busy && <div className="busy" role="status" aria-live="polite"><span className="spinner" />{editor.busy}</div>}
    {editor.message && <div className="toast" role="status" aria-live="polite" aria-atomic="true">
      {editor.message}
      {editor.notificationAction && <button type="button" className="toast-action" onClick={editor.notificationAction.run}>{editor.notificationAction.label}</button>}
    </div>}
  </div>;
}
