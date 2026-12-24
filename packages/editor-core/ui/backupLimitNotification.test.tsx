import 'fake-indexeddb/auto';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { SAVE_RESULT_UNKNOWN } from '../platform';
import { BACKUP_EXPORT_LIMIT_MESSAGE, BACKUP_LIMITS } from '../storage/backupCodec';
import { createDocument, getLastBackupAt, listDocuments, recordBackup } from '../storage/database';
import { clearStorage } from '../storage/database.test-helper';
import { createTestRoot } from '../util/reactRoot.test-helper';
import { useEditorController, type EditorController } from './useEditorController';

it('notifies about individual exports without writing a file or advancing backup dates at the limit', async () => {
  await clearStorage();
  const first = await createDocument('残す編み図', 1, 1);
  const second = await createDocument('残す編み図2', 1, 1);
  await recordBackup([first.id], 123);
  const before = await listDocuments();
  const saveFile = vi.fn(async () => SAVE_RESULT_UNKNOWN);
  const { render, unmount } = createTestRoot();
  const original = BACKUP_LIMITS.maxDocuments;
  let editor!: EditorController;
  function Probe() {
    editor = useEditorController({
      initialize: async () => ({ documents: before, activeId: first.id, blocks: [] }),
      platform: { saveFile }, askText: async () => null, askConfirm: async () => false,
    });
    return null;
  }
  try {
    await render(<Probe />);
    Object.assign(BACKUP_LIMITS, { maxDocuments: 1 });
    await act(async () => editor.backups.backup(true));
    expect(editor.notices.message).toBe(BACKUP_EXPORT_LIMIT_MESSAGE);
    expect(saveFile).not.toHaveBeenCalled();
    expect(await getLastBackupAt(first.id)).toBe(123);
    expect(await getLastBackupAt(second.id)).toBeUndefined();
    expect(await listDocuments()).toEqual(before);
    expect(editor.notices.busy).toBeUndefined();
  } finally {
    Object.assign(BACKUP_LIMITS, { maxDocuments: original });
    await unmount();
  }
});
