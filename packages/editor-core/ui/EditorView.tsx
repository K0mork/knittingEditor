import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { BoardCanvas, type CanvasMode } from '../canvas/BoardCanvas';
import { backupStatusText } from '../state/backupReminder';
import { BackupReminderBar } from './BackupReminderBar';
import { BlocksPanel } from './BlocksPanel';
import { ColorPicker } from './ColorPicker';
import { DocumentsPanel } from './DocumentsPanel';
import { EditorDrawer } from './EditorDrawer';
import { EditorToolbar } from './EditorToolbar';
import { ExportControls } from './ExportControls';
import { GridControls } from './GridControls';
import { HistoryButtons } from './HistoryButtons';
import { KnitFullScreenControls } from './KnitFullScreenControls';
import { KnitRowControls } from './KnitRowControls';
import { knitRowBandWidth, readKnitControlsSide, saveKnitControlsSide, type KnitRowControlsSide } from './knitControlsSide';
import { gestureHintText, historyTitles, useInputEnvironment } from './inputEnvironment';
import { PasteToolbar, SelectionToolbar } from './SelectionToolbars';
import { StitchPicker } from './StitchPicker';
import type { EditorController, EditorPanel } from './useEditorController';
import type { KnitFullScreenOrientation } from './useKnitFullScreen';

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
   * Web版はテンプレート・アプリ・プライバシーポリシーへのリンクを渡し、iOS版は「Pro（購入・復元）」のボタンを渡す。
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
  /**
   * 編み進めモード（Pro）。iOS版だけが渡す。渡さないと操作メニューに「編む」を出さない。
   * Web版には編み進めモードの入口を出さない。
   */
  knitting?: EditorKnitting;
}

export interface EditorKnitting {
  /** 編み進めモードに入ったとき・抜けたときに呼ぶ。iOS版は画面の自動消灯を切り替える。 */
  onActiveChange?: (active: boolean) => void;
  /** 全画面に入ったとき・終えたときに呼ぶ。iOS版はステータスバーを隠す。 */
  onFullScreenChange?: (active: boolean) => void;
  /** 固定する画面の向きが変わったときに呼ぶ。`undefined`は端末の向きに従う。 */
  onOrientationChange?: (orientation?: KnitFullScreenOrientation) => void;
  /** 画面の向きを固定できる端末か。iPhoneだけが渡し、画面を回すボタンを出す。 */
  canFixOrientation?: boolean;
  /** 「編む」ボタンの2行目に出す案内。読み上げでは「編む、」に続けて読む。 */
  entryNote?: string;
  /** 「編む」を押したとき。省略するとそのまま編み進めモードに入る。 */
  onEnter?: () => void;
  /** 編み進めモード中に段送りのそばに出す案内。全画面では出さない。 */
  trialNote?: string;
}

const ACTION_BAR_PANELS: Array<{ panel: EditorPanel; label: string }> = [
  { panel: 'grid', label: '盤面' },
  { panel: 'blocks', label: 'ブロック' },
  { panel: 'export', label: '出力' },
];

/** 操作のヒントを出しておく時間。盤面の下の段を隠すので、読み終えたころに消す。 */
export const GESTURE_HINT_DURATION_MS = 10_000;

/** 全画面の操作のヒントを出しておく時間。編み図だけを見せる画面なので、短くする。 */
export const FULL_SCREEN_HINT_DURATION_MS = 5_000;

/** 編み進めモードの操作メニューに置く、アイコンだけの小さなボタン。 */
function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="knit-action-icon" aria-label={label} title={label} onClick={onClick}>{children}</button>;
}

/** 段送りの位置を左右に入れ替えるアイコン。左右反対向きの2本の矢印。 */
function SideSwitchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 8h16M16 4l4 4-4 4" />
    <path d="M20 16H4M8 12l-4 4 4 4" />
  </svg>;
}

/** 画面の向きを変えるアイコン。傾けた端末と、その周りを回る2本の矢印。 */
function TurnScreenIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <rect x="8.4" y="5.4" width="7.2" height="13.2" rx="1.6" transform="rotate(-45 12 12)" />
    <path d="M15 2.6a9.9 9.9 0 0 1 6.4 6.4M9 21.4A9.9 9.9 0 0 1 2.6 15" />
    <path d="M18.3 2l-3.3.6 1.4 3M5.7 22l3.3-.6-1.4-3" />
  </svg>;
}

/** 盤面の下に出す操作のヒント。開いてから`duration`で消える。 */
function TimedHint({ text, duration }: { text: string; duration: number }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), duration);
    return () => window.clearTimeout(timer);
  }, [duration]);
  return <div className={visible ? 'gesture-hint' : 'gesture-hint is-hidden'} aria-hidden={!visible || undefined}>{text}</div>;
}

function GestureHint({ pointerZoomGesture, mode }: { mode: CanvasMode; pointerZoomGesture?: 'pinch' }) {
  return <TimedHint text={gestureHintText(mode, useInputEnvironment(), pointerZoomGesture)} duration={GESTURE_HINT_DURATION_MS} />;
}

/**
 * ヘッダーの実測高さをCSS変数へ、ルートの文字サイズを`data-large-text`へ反映する。
 * Dynamic Typeの変更・回転・長い編み図名ではヘッダーの高さが変わるので、ResizeObserverで測り直す。
 * ResizeObserverが無い環境では`resize`だけで追従する。戻り値は後片付け。
 */
export function watchHeaderLayout(header: HTMLElement, shell: HTMLElement, bandRows?: number) {
  const update = () => {
    const height = header.getBoundingClientRect().height;
    if (height > 0) shell.style.setProperty('--app-header-height', `${height}px`);
    // iOSのDynamic Typeで本文が21px以上（xxL以上）になったら、折り返しや横スクロールの
    // レイアウトに切り替える。既定の16px/17pxではorigin/mainと同じ見た目にする。
    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (rootFontSize >= 21) shell.dataset.largeText = '';
    else delete shell.dataset.largeText;
    // 左に置いた段送りを、段番号の帯の右へ置くために実際の帯の幅を渡す。
    if (bandRows !== undefined) shell.style.setProperty('--knit-row-band', `${knitRowBandWidth(bandRows, rootFontSize || 16)}px`);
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
export function EditorView({ editor, renderTitle, onGuideClick, requestRestore, backupNote, documentsNote, notice, children, knitting }: EditorViewProps) {
  const { session, tools, panels, edits, range, charts, blocks, exports, backups, notices, canvas, dialogs } = editor;
  // 入口を出さない（Web版）ときは、編み進めモードの状態があっても編集画面として扱う。
  const knitActive = knitting !== undefined && editor.knitting.active;
  const fullScreen = editor.knitting.fullScreen;
  const knitFullScreen = knitActive && fullScreen.active;
  const { mode } = tools;
  const { panel } = panels;
  const { selection, copiedBlock } = range;
  const history = historyTitles(useInputEnvironment());
  const { board, activeDocument, dirty } = session;
  // 段番号の帯の幅は、段送りを左に置く編み進めモードの間だけ測る。
  const bandRows = knitActive ? board?.rows : undefined;
  const headerRef = useRef<HTMLElement>(null);
  const editorShown = Boolean(board && activeDocument);
  const [controlsSide, setControlsSide] = useState<KnitRowControlsSide>(() => (knitting ? readKnitControlsSide() : 'right'));
  const switchControlsSide = () => {
    const next = controlsSide === 'left' ? 'right' : 'left';
    saveKnitControlsSide(next);
    setControlsSide(next);
  };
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
    return watchHeaderLayout(header, shell, bandRows);
  }, [editorShown, bandRows]);
  const onKnitActiveChange = knitting?.onActiveChange;
  useEffect(() => { onKnitActiveChange?.(knitActive); }, [knitActive, onKnitActiveChange]);
  const onFullScreenChange = knitting?.onFullScreenChange;
  useEffect(() => { onFullScreenChange?.(knitFullScreen); }, [knitFullScreen, onFullScreenChange]);
  const canFixOrientation = knitting?.canFixOrientation === true;
  const { orientation, releaseOrientation } = fullScreen;
  // 向きを固定できない画面では、固定を残さない。iPhone Duoは開くと固定できなくなる。
  useEffect(() => { if (orientation && !canFixOrientation) releaseOrientation(); }, [orientation, canFixOrientation, releaseOrientation]);
  const onOrientationChange = knitting?.onOrientationChange;
  const reportedOrientation = canFixOrientation ? orientation : undefined;
  useEffect(() => { onOrientationChange?.(reportedOrientation); }, [reportedOrientation, onOrientationChange]);
  if (notices.initializationError) return <main className="loading" role="alert">編み図を読み込めませんでした：{notices.initializationError}<button onClick={() => window.location.reload()}>再読み込み</button></main>;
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
  const noticeRowFree = !knitFullScreen && !backups.backupReminder.saveFailureShown && !panel && !notices.busy;

  return <div className={knitFullScreen ? 'app-shell knit-full-screen' : 'app-shell'}>
    {/* 全画面では編み図だけを見せる。題字と操作はCSSで隠し、読み上げとフォーカスの対象からも外す。 */}
    <header ref={headerRef} className="app-header">
      {renderTitle(documentStatus)}
      <div className="header-actions">
        <a className="header-guide" href="/guide/" onClick={onGuideClick}>使い方</a>
        {/* 編み進めモードでは編み図の切り替え・作成・削除をさせない。 */}
        {!knitActive && <button className="header-document" aria-controls="app-drawer" aria-expanded={panel === 'documents'} onClick={() => panels.togglePanel('documents')}>編み図</button>}
      </div>
    </header>

    <main className={knitActive
      ? `workspace knitting${!knitFullScreen && controlsSide === 'left' ? ' knit-controls-left' : ''}`
      : 'workspace'}>
      {!knitActive && <EditorToolbar selectedColor={tools.selectedColor} colorPickerOpen={tools.colorPickerOpen} onColorPickerOpenChange={tools.setColorPickerOpen} currentStitch={tools.currentStitch} stitchPickerOpen={tools.stitchPickerOpen} onStitchPickerOpenChange={tools.setStitchPickerOpen} mode={mode} onChooseMode={tools.chooseMode} copiedBlock={copiedBlock} onStartPaste={range.startPaste} />}

      {!knitActive && tools.colorPickerOpen && <ColorPicker
        board={board}
        revision={session.revision}
        selectedColor={tools.selectedColor}
        onSelect={tools.selectColor}
        onChange={tools.setSelectedColor}
        onClose={() => tools.setColorPickerOpen(false)}
      />}

      {!knitActive && tools.stitchPickerOpen && <StitchPicker
        selectedStitch={tools.selectedStitch}
        onClose={() => tools.setStitchPickerOpen(false)}
        onSelect={tools.selectStitch}
      />}

      {!knitActive && mode === 'paste' && <PasteToolbar onCancel={() => tools.chooseMode('draw')} />}
      {!knitActive && selection && <SelectionToolbar onCopy={range.copySelection} onSaveSelectionAsBlock={() => void blocks.saveSelectionAsBlock()}
        onErase={range.eraseSelection} onCancel={range.clearSelection} />}

      {/* 保存の失敗は勧めと同じ段に出し、勧めより優先する。どちらも手を止めたときだけ出し入れする。 */}
      {backups.backupReminder.saveFailureShown && <section className="backup-reminder" aria-label="保存の失敗">
        <p role="alert">端末内への保存に失敗しています。「出力」から.knitのバックアップを書き出してください。</p>
      </section>}
      {noticeRowFree && notice}
      {noticeRowFree && !notice && backups.backupReminder.kind && <BackupReminderBar kind={backups.backupReminder.kind}
        lastBackupAt={backups.backupReminder.lastBackupAt} onBackup={() => void backups.backup(false)} onSnooze={backups.backupReminder.snooze} />}

      <section className="canvas-wrap">
        <BoardCanvas zoomRef={canvas.boardZoomRef} board={board} background={session.backgroundColor} revision={session.revision} stitchKey={tools.selectedStitch} color={tools.selectedColor} mode={knitActive ? 'knit' : mode}
          selection={knitActive ? undefined : selection} pasteBlock={range.pasteBlock} onChange={edits.strokeChanged} onEditEnd={edits.commitStroke} onSelectionChange={range.setSelection} onPasteComplete={range.handlePasteComplete}
          knitRow={knitActive ? editor.knitting.row : undefined}
          onTapSide={knitFullScreen ? (side) => { if (side === 'right') editor.knitting.nextRow(); else editor.knitting.previousRow(); } : undefined} />
        {/* 編み進めモードの出入りで操作が変わるので、ヒントを出し直す。 */}
        {!knitFullScreen && <GestureHint key={knitActive ? 'knit' : 'edit'} mode={knitActive ? 'knit' : mode} pointerZoomGesture={canvas.pointerZoomGesture} />}
        {knitFullScreen && <TimedHint text="左をタップ：前の段　右をタップ：次の段" duration={FULL_SCREEN_HINT_DURATION_MS} />}
        {knitFullScreen && <KnitFullScreenControls row={editor.knitting.row} onNext={editor.knitting.nextRow} onPrevious={editor.knitting.previousRow} onExit={fullScreen.exit} />}
        {knitActive && !knitFullScreen && <KnitRowControls row={editor.knitting.row} total={editor.knitting.totalRows}
          note={knitting?.trialNote} side={controlsSide} onNext={editor.knitting.nextRow} onPrevious={editor.knitting.previousRow} onChooseRow={() => void editor.knitting.chooseRow()} />}
      </section>

      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{knitActive ? '編み進めモード。盤面は編集できません。' : `${tools.modeLabel}モード。${selection ? '選択範囲あり' : '選択範囲なし'}`}</p>

      {knitActive
        ? <nav className="action-bar knit-actions" aria-label="操作メニュー">
          <button type="button" onClick={editor.knitting.exit}>編集に戻る</button>
          <button type="button" onClick={() => fullScreen.enter()}>全画面</button>
          <IconAction label={controlsSide === 'left' ? '段送りを右へ' : '段送りを左へ'} onClick={switchControlsSide}><SideSwitchIcon /></IconAction>
          {canFixOrientation && <IconAction label={fullScreen.displayedOrientation === 'portrait' ? '画面を横向きにする' : '画面を縦向きにする'} onClick={fullScreen.turn}><TurnScreenIcon /></IconAction>}
        </nav>
        : <nav className="action-bar" aria-label="操作メニュー">
          {ACTION_BAR_PANELS.map((item) => <button key={item.panel} aria-controls="app-drawer" aria-expanded={panel === item.panel} onClick={() => panels.togglePanel(item.panel)}>{item.label}</button>)}
          {knitting && <button type="button" className="knit-entry" aria-label={knitting.entryNote ? `編む、${knitting.entryNote}` : undefined} onClick={(event) => {
            // WebKitはクリックしたボタンへフォーカスを移さないので、案内を閉じたあと戻せるよう明示的に移す。
            event.currentTarget.focus();
            if (knitting.onEnter) knitting.onEnter();
            else void editor.knitting.enter();
          }}>編む{knitting.entryNote && <small className="knit-entry-note">{knitting.entryNote}</small>}</button>}
          {/* 上の道具列は狭い画面で余白が無いので、親指の届く操作メニューに置く。盤面には重ねない。 */}
          <HistoryButtons className={panel === 'grid' ? 'history-tools grid-panel-open' : 'history-tools'}
            undoTitle={history.undo} redoTitle={history.redo} canUndo={session.canUndo} canRedo={session.canRedo}
            onUndo={edits.undo} onRedo={edits.redo} showLabels />
        </nav>}
    </main>

    {panel && !knitActive && <EditorDrawer panel={panel} panelRef={panels.panelRef}
      headingTools={panel === 'grid' && <HistoryButtons className="history-tools" undoTitle={history.undo} redoTitle={history.redo} canUndo={session.canUndo} canRedo={session.canRedo} onUndo={edits.undo} onRedo={edits.redo} />}
      onClose={panels.closePanel}>
      {panel === 'documents' && <DocumentsPanel documents={session.documents} activeDocumentId={activeDocument.id} documentsNote={documentsNote}
        onCreateNewDocument={() => void charts.createNewDocument()}
        onOpenDocument={(document) => void charts.switchDocument(document)} onRenameDocument={(document) => void charts.renameChart(document)}
        onDuplicateDocument={(document) => void charts.duplicateChart(document)}
        onDeleteDocument={(document) => void charts.deleteChart(document)} onDeleteDocuments={(documents) => void charts.deleteCharts(documents)} />}
      {panel === 'grid' && <GridControls board={board} backgroundColor={session.backgroundColor} onBackgroundColorChange={session.setBackgroundColor} changed={edits.changed} askText={dialogs.askText} askConfirm={dialogs.askConfirm} notify={notices.notify} />}
      {panel === 'blocks' && <BlocksPanel selection={selection} blocks={session.blocks} onCopySelection={range.copySelection} onSaveSelectionAsBlock={() => void blocks.saveSelectionAsBlock()} onStartSelecting={range.startSelecting}
        onChoosePasteBlock={range.choosePasteBlock} onRemoveBlock={(block) => void blocks.removeBlock(block)} />}
      {panel === 'export' && <ExportControls board={board} revision={session.revision} onPng={exports.runPngExport} onPdf={exports.runPdfExport} onBackup={backups.backup}
        onRestore={() => { if (!requestRestore?.()) backups.fileInputRef.current?.click(); }}
        backupStatus={backups.backupReminder.loaded ? backupStatusText(backups.backupReminder.lastBackupAt) : undefined}
        backupNote={backupNote} />}
    </EditorDrawer>}

    {/* Safariでは未登録の独自拡張子が選択できなくなるため、形式は復元処理で検証する。 */}
    <input ref={backups.fileInputRef} hidden type="file" onChange={(event) => { void backups.restore(event.target.files?.[0]); event.target.value = ''; }} />
    {children}
    {notices.busy && <div className="busy" role="status" aria-live="polite"><span className="spinner" />{notices.busy}</div>}
    {notices.message && <div className={notices.spokenOnly ? 'visually-hidden' : 'toast'} role="status" aria-live="polite" aria-atomic="true">
      {notices.message}
      {notices.notificationAction && <button type="button" className="toast-action" onClick={notices.notificationAction.run}>{notices.notificationAction.label}</button>}
    </div>}
  </div>;
}
