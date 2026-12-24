import SwiftUI
import UIKit
@preconcurrency import WebKit

/// メニューバーとキーボードショートカットから実行する編集画面の操作。
///
/// `rawValue`はWeb側の`ios/Web/src/nativeBridge.ts`の`NATIVE_COMMANDS`と一致させる。
/// 操作の中身はWeb側の画面のボタンと同じ処理で、ネイティブは呼び出すだけにする。
enum EditorCommand: String, CaseIterable, Sendable {
    case newDocument
    case restoreBackup
    case exportBackup
    case exportAllBackup
    case exportPng
    case exportPdf
    case undo
    case redo
    /// 選択範囲の記号と線を、画面の「消去」と同じ処理で消す（#428）。
    case eraseSelection
    case openGuide
    /// Apple Pencilのダブルタップで、描くと消すを切り替える（#269）。メニューには載せない。
    case toggleEraser
    case zoomIn
    case zoomOut
    /// 編み進めモードのハードウェアキーボードの操作。メニューには載せない。
    case knitNextRow
    case knitPreviousRow
    case exitKnitFullScreen

    static let eventName = "knittingEditorNativeCommand"

    /// Web側へ操作を届けるスクリプト。`rawValue`は英字だけなので、そのまま文字列へ埋め込める。
    var dispatchScript: String {
        "window.dispatchEvent(new CustomEvent('\(Self.eventName)',{detail:'\(rawValue)'}));"
    }

    /// 編み進めモードで押したキーの操作（↑は次の段、↓は前の段、Escは全画面を終える）。
    /// 修飾キーと一緒に押したキーは、ほかのショートカットなので受けない。
    init?(knitKey keyCode: UIKeyboardHIDUsage, modifiers: UIKeyModifierFlags) {
        guard modifiers.isDisjoint(with: [.command, .shift, .alternate, .control]) else { return nil }
        switch keyCode {
        case .keyboardUpArrow: self = .knitNextRow
        case .keyboardDownArrow: self = .knitPreviousRow
        case .keyboardEscape: self = .exitKnitFullScreen
        default: return nil
        }
    }
}

/// Web側の編集履歴と範囲消去の状態。メニューの項目を画面のボタンと同じ条件で選べるようにする。
struct EditorCommandState: Equatable, Sendable {
    var canUndo = false
    var canRedo = false
    /// 範囲を選んでいて、入力欄の編集中でもモーダル表示中でもないときだけ真（#428）。
    var canEraseSelection = false
}

extension WebViewModel {
    /// 編集画面が動いているときだけ操作を受け付ける。使い方ページと読み込み中、
    /// 保存画面・共有シート・Document Pickerを出している間は選べない。
    func canPerform(_ command: EditorCommand) -> Bool {
        Self.canPerform(
            command,
            webContentReady: webContentReady,
            presentingNativeUI: isPresentingNativeUI,
            state: editorCommandState
        )
    }

    nonisolated static func canPerform(
        _ command: EditorCommand,
        webContentReady: Bool,
        presentingNativeUI: Bool = false,
        state: EditorCommandState
    ) -> Bool {
        // 保存先の選択や共有シートを出している間に、Web側で次の出力やダイアログを始めない。
        guard webContentReady, !presentingNativeUI else { return false }
        switch command {
        case .undo: return state.canUndo
        case .redo: return state.canRedo
        case .eraseSelection: return state.canEraseSelection
        default: return true
        }
    }

    func perform(_ command: EditorCommand) {
        guard canPerform(command), let webView else { return }
        // 表示中の画面を`isPresentingNativeUI`で数え漏らしたときの備え。
        guard webView.window?.rootViewController?.presentedViewController == nil else { return }
        webView.evaluateJavaScript(command.dispatchScript, completionHandler: nil)
    }

    /// 編み進めモードの間だけ、ハードウェアキーボードのキーを段送りにする。
    /// 段番号の入力や案内を開いている間のキーは、Web側が見分けて何もしない。
    func performKnitKey(_ keyCode: UIKeyboardHIDUsage, modifiers: UIKeyModifierFlags) {
        guard isKnitModeActive, let command = EditorCommand(knitKey: keyCode, modifiers: modifiers) else { return }
        perform(command)
    }
}

/// iPadのメニューバーに載せる項目。iPadOS 26以降は、ここでショートカットも確認できる。
///
/// キーの割り当ては、iPadOSの慣習（⌘N・⌘O・⌘S・⌘Z・⇧⌘Z）と、Web版のキー操作（⌘Z・⇧⌘Z）、
/// 範囲消去のdelete（修飾キーなし、#428）に合わせる。
/// 復元（⌘O）はここに置かない。「ファイル」アプリから`.knit`を開けるよう`LSSupportsOpeningDocumentsInPlace`を
/// 有効にすると、iPadOSが「ファイル」メニューの先頭に「開く…」（⌘O）と「最近使った項目を開く」を足す。
/// 同じ⌘Oの項目を置くと、その項目を含むグループがまるごとメニューから外れ、⌘Nも効かなくなった（#149、
/// iOS 26.5のSimulator）。「開く…」は外せないので、`AppDelegate`で受けて復元につなぐ。
/// 使い方は慣習の⌘?にすると、メニューに載ってもiPadのSimulatorで押したときに呼ばれなかった
/// （⇧⌘/も同じ。原因は確かめていない）。押して動くことを確かめた⇧⌘H（Help）にする。
struct EditorCommands: Commands {
    let model: WebViewModel

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            item("新しい編み図…", .newDocument, "n")
        }
        CommandGroup(replacing: .saveItem) {
            item("この編み図をバックアップ…", .exportBackup, "s")
            item("全データをバックアップ…", .exportAllBackup, "s", modifiers: [.command, .option])
        }
        CommandGroup(replacing: .importExport) {
            item("PNGで書き出す…", .exportPng, "e", modifiers: [.command, .shift])
            item("PDFで書き出す…", .exportPdf, "p")
        }
        // 標準の「取り消す」はUIKitの取り消し管理へ送られ、Web側の編集履歴には届かない。
        // 入力欄の文字の取り消しも、Web側が入力中は選べる状態にして、ここから`execCommand`で行う。
        CommandGroup(replacing: .undoRedo) {
            item("元に戻す", .undo, "z")
            item("やり直す", .redo, "z", modifiers: [.command, .shift])
        }
        // 範囲を選んでいる間だけ選べる（#428）。盤面にフォーカスがあるとき、WKWebViewはハードウェアの
        // キーをページの`keydown`へ渡さないため、Deleteはこのメニュー項目で受ける。選べないときの
        // DeleteはUIKitがそのまま入力欄へ渡し、入力中の文字が消える。
        // 「編集」メニューの「すべてを選択」の後ろ（`.pasteboard`の後）に置く。
        CommandGroup(after: .pasteboard) {
            item("選んだ範囲を消去", .eraseSelection, .delete, modifiers: [])
        }
        // `.toolbar`は標準の「表示」メニュー内の配置先。盤面の倍率もここにまとめる。
        CommandGroup(after: .toolbar) {
            item("拡大", .zoomIn, KeyEquivalent("+"))
            item("縮小", .zoomOut, KeyEquivalent("-"))
        }
        CommandGroup(replacing: .help) {
            item("棒針編み図の使い方", .openGuide, "h", modifiers: [.command, .shift])
        }
    }

    private func item(
        _ title: String,
        _ command: EditorCommand,
        _ key: KeyEquivalent,
        modifiers: EventModifiers = .command
    ) -> some View {
        Button(title) { model.perform(command) }
            .keyboardShortcut(key, modifiers: modifiers)
            .disabled(!model.canPerform(command))
    }
}

/// iPadOSが「ファイル」メニューに足す「開く…」（⌘O、`open:`）を受け取り、バックアップの復元につなぐ（#149）。
/// アプリの委譲先はレスポンダチェーンの最後にあるので、編集画面のどこにフォーカスがあっても届く。
final class AppDelegate: UIResponder, UIApplicationDelegate {
    weak var model: WebViewModel?

    #if DEBUG
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        // 文字のundo/redo後にUIKitのアニメーション完了通知が来ないSimulator向け。
        // この引数を付けたUIテストだけに適用し、Releaseの動作は変えない。
        if ProcessInfo.processInfo.arguments.contains("-uiTestingDisableAnimations") {
            UIView.setAnimationsEnabled(false)
        }
        return true
    }
    #endif

    /// 編み進めモードの全画面で、選ばれた画面の向きに固定する。iPadではシステムがこの値を使わない。
    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        model?.supportedOrientations ?? .all
    }

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(open(_:)) { return model?.canPerform(.restoreBackup) ?? false }
        return super.canPerformAction(action, withSender: sender)
    }

    @objc func open(_ sender: Any?) {
        model?.perform(.restoreBackup)
    }
}
