import { NO_ANALYTICS } from '../analytics';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as database from '../storage/database';
import { useEditorController } from './useEditorController';
import {
  askConfirm, edit, editor, quota, root, setEditor, setUpEditorControllerTest, source, track,
} from './editorControllerTestHarness';

setUpEditorControllerTest();

it('reports the original initialization error category', async () => {
  function FailedProbe() {
    useEditorController({
      initialize: async () => { throw quota; },
      platform: { saveFile: async () => ({ saved: Promise.resolve(undefined) }) },
      askText: async () => null,
      askConfirm,
      analytics: { track, trackFirstEdit: vi.fn() },
    });
    return null;
  }
  await act(async () => { root.render(<FailedProbe />); });
  expect(track).toHaveBeenCalledWith('operation_failed', {
    operation_name: 'editor_init', failure_reason: 'storage_quota',
  });
});


describe('save failure analytics', () => {
  it.each(['autosave', 'manual', 'background'] as const)('records %s failures once until a successful write', async (trigger) => {
    const save = vi.spyOn(database, 'saveDocument').mockRejectedValue(quota);
    await edit();
    await act(async () => { await editor.session.saveNow(trigger); });
    expect(track.mock.calls.filter(([name]) => name === 'save_failed')).toEqual([
      ['save_failed', { save_trigger: trigger, failure_reason: 'storage_quota' }],
    ]);
    // 自動の保存の失敗は、ヘッダーと盤面の上の帯が知らせる。
    if (trigger === 'manual') expect(editor.notices.message).toContain('保存');
    else expect(editor.notices.message).toBe('');
    await edit();
    await act(async () => {
      await editor.session.saveNow('autosave');
      await editor.session.saveNow('manual');
      await editor.session.saveNow('background');
    });
    expect(track.mock.calls.filter(([name]) => name === 'save_failed')).toHaveLength(1);
    save.mockRestore();
    // 成功と次の失敗の間に再描画がなくても抑制を解除する。
    await act(async () => {
      await editor.session.saveNow();
      expect(track.mock.calls.filter(([name]) => name === 'save_failed')).toHaveLength(1);
      editor.session.changed();
      vi.spyOn(database, 'saveDocument').mockRejectedValue(new Error('送らない文面'));
      await editor.session.saveNow('manual');
    });
    expect(track.mock.calls.filter(([name]) => name === 'save_failed')).toEqual([
      ['save_failed', { save_trigger: trigger, failure_reason: 'storage_quota' }],
      ['save_failed', { save_trigger: 'manual', failure_reason: 'unknown' }],
    ]);
  });

  it('keeps the default NO_ANALYTICS path silent and preserves save notifications', async () => {
    function OfflineProbe() {
      setEditor(useEditorController({
        initialize: async () => ({ documents: [source], activeId: source.id, blocks: [] }),
        platform: { saveFile: async () => ({ saved: Promise.resolve(undefined) }) },
        askText: async () => null,
        askConfirm,
      }));
      return null;
    }
    const noopTrack = vi.spyOn(NO_ANALYTICS, 'track');
    await act(async () => { root.render(<OfflineProbe />); });
    track.mockClear();
    noopTrack.mockClear();
    await edit();
    vi.spyOn(database, 'saveDocument').mockRejectedValue(new DOMException('送らない文面', 'UnknownError'));
    await act(async () => { await editor.session.saveNow(); });
    expect(noopTrack).toHaveBeenCalledWith('save_failed', { save_trigger: 'manual', failure_reason: 'storage' });
    expect(track).not.toHaveBeenCalled();
    expect(editor.session.saveFailed).toBe(true);
    expect(editor.session.dirty).toBe(true);
    expect(editor.notices.message).toContain('保存');
  });
});

describe('save success notification', () => {
  // Web版はこの通知を最初の保存の後の`navigator.storage.persist()`（#486）に使う。
  it('notifies the host after each successful save and not after a failed one', async () => {
    const onSaveSuccess = vi.fn();
    function SaveProbe() {
      setEditor(useEditorController({
        initialize: async () => ({ documents: [source], activeId: source.id, blocks: [] }),
        platform: { saveFile: async () => ({ saved: Promise.resolve(undefined) }) },
        askText: async () => null,
        askConfirm,
        onSaveSuccess,
      }));
      return null;
    }
    await act(async () => { root.render(<SaveProbe />); });
    await edit();
    await act(async () => { await editor.session.saveNow(); });
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
    await act(async () => {
      editor.session.changed();
      vi.spyOn(database, 'saveDocument').mockRejectedValueOnce(quota);
      await editor.session.saveNow();
    });
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
    // 保存に成功するたびに呼ぶ。1回だけにすることはホスト側（Webの`requestPersistentStorageOnce`）の役割。
    await act(async () => { await editor.session.saveNow(); });
    expect(onSaveSuccess).toHaveBeenCalledTimes(2);
  });
});
