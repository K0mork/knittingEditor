import { useCallback, useMemo } from 'react';
import { listBlocks } from '@knitting-editor/editor-core/storage/database';
import { EditorView } from '@knitting-editor/editor-core/ui/EditorView';
import { useEditorController } from '@knitting-editor/editor-core/ui/useEditorController';
import { createGuideNavigation } from '@knitting-editor/editor-core/ui/guideNavigation';
import { trackLinkClick, webAnalytics } from './analytics';
import { APP_STORE_URL, AppStoreNotice, useAppStoreNotice } from './appStoreNotice';
import { createWebPlatform } from './platform';
import { requestPersistentStorageOnce } from './persistentStorage';
import { useShareOffer } from './ShareFileDialog';
import { initializeStorage } from './storage/database';

// Web版はブラウザ標準のダイアログをそのまま使う。iOS版はWKWebViewでの見た目と
// キーボード表示が合わないため、アプリ内ダイアログへ差し替えている。
const askText = (title: string, defaultValue = '') => Promise.resolve(window.prompt(title, defaultValue));
const askConfirm = (title: string) => Promise.resolve(window.confirm(title));

async function initialize() {
  const storage = await initializeStorage();
  return { ...storage, blocks: await listBlocks() };
}

export default function App() {
  const { offerShare, dialog: shareDialog } = useShareOffer();
  const platform = useMemo(() => createWebPlatform(offerShare), [offerShare]);
  const editor = useEditorController({ initialize, platform, analytics: webAnalytics, askText, askConfirm, onSaveSuccess: requestPersistentStorageOnce });
  const appStoreNotice = useAppStoreNotice();

  const saveNow = editor.session.saveNow;
  const navigateAfterSaving = useMemo(() => createGuideNavigation({
    save: () => saveNow(),
    notify: editor.notices.notify,
    navigate: (destination) => window.location.assign(destination),
  }), [saveNow, editor.notices.notify]);
  // 同一タブで開く内部リンクは、自動保存の待機中でも編集を失わないよう保存を待つ。
  const openInternalLink = useCallback((event: React.MouseEvent<HTMLAnchorElement>, destinationLabel: string) => {
    // 新しいタブで開く操作は編集画面を破棄しないので、リンク本来の動作を保つ。
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    void navigateAfterSaving(event.currentTarget.href, destinationLabel);
  }, [navigateAfterSaving]);
  const openGuide = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => openInternalLink(event, '使い方'),
    [openInternalLink],
  );
  const openTemplates = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => openInternalLink(event, '編み図のテンプレート'),
    [openInternalLink],
  );
  const openPrivacy = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => openInternalLink(event, 'プライバシーポリシー'),
    [openInternalLink],
  );

  return <EditorView
    editor={editor}
    onGuideClick={openGuide}
    renderTitle={(documentStatus) => <div className="app-title">
      <h1>棒針編み図エディタ</h1>
      <p className="app-document-name" aria-live="polite" aria-atomic="true">{documentStatus}</p>
    </div>}
    backupNote="端末内データはブラウザ操作で消える場合があります。定期的にバックアップを書き出してください。"
    documentsNote={<>
      <p><a href="/templates/" onClick={openTemplates}>編み図のテンプレート</a></p>
      {/* 編集中のタブを残すため、App Storeは新しいタブで開く。 */}
      <p><a href={APP_STORE_URL} target="_blank" rel="noopener" onClick={() => trackLinkClick('app_store')}>iPhone・iPad版アプリ</a></p>
      <p><a href="/privacy/" onClick={openPrivacy}>プライバシーポリシー</a></p>
    </>}
    notice={appStoreNotice.shown ? <AppStoreNotice onDismiss={appStoreNotice.dismiss} /> : undefined}
  >{shareDialog}</EditorView>;
}
