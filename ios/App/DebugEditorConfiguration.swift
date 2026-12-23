#if DEBUG
import Foundation

/// UIテスト用。Releaseでは環境変数の読み取りもスクリプトの生成も含めない。
enum DebugEditorConfiguration {
    static func userScriptSource(environment: [String: String]) -> String? {
        var values: [String: Any] = [:]
        if let raw = environment["KNITTING_EDITOR_AUTOSAVE_DELAY_MS"],
           let delay = Int(raw), (0...2_147_483_647).contains(delay) {
            values["autosaveDelayMs"] = delay
        }
        if let size = environment["KNITTING_EDITOR_BRIDGE_IO_SIZE"], ["small", "medium", "large"].contains(size) {
            values["bridgeIOSize"] = size
        }
        // アプリ更新シミュレーションの更新前アプリがfixtureを書き込む（#446）。値は「1」だけを受け入れる。
        if environment["KNITTING_EDITOR_APP_UPDATE_FIXTURE"] == "1" {
            values["appUpdateFixture"] = true
        }
        guard !values.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: values, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else { return nil }
        return "window.knittingEditorDebugConfiguration=Object.freeze(\(json));"
    }

    /// UIテスト用のProの購入状態（`KNITTING_EDITOR_PRO_STORE`）。
    enum ProStoreSetup: String, Equatable {
        case purchased
        case notPurchased
        case restorable
        case checking
    }

    /// 未指定・不明な値は`nil`にして、通常のStoreKitの動作を変えない。
    static func proStoreSetup(environment: [String: String]) -> ProStoreSetup? {
        environment["KNITTING_EDITOR_PRO_STORE"].flatMap(ProStoreSetup.init(rawValue:))
    }

    /// アプリ起動時の、`proStore.start()`より前に呼ぶ。すべての値で価格取得は`nil`を返し、
    /// 同期はApp Storeへ接続しない。
    @MainActor
    static func applyProStoreSetup(environment: [String: String], to store: ProStore) {
        guard let setup = proStoreSetup(environment: environment) else { return }
        store.fetchProduct = { nil }
        store.syncWithAppStore = {}
        switch setup {
        case .purchased:
            store.checkEntitlement = { .active }
        case .notPurchased:
            store.checkEntitlement = { .notFound }
        case .restorable:
            var restored = false
            store.syncWithAppStore = { restored = true }
            store.checkEntitlement = { restored ? .active : .notFound }
        case .checking:
            store.checkEntitlement = {
                // UIテストの間は終わらないほど待ち、テストの終了時はキャンセルで終われるようにする。
                try? await Task.sleep(nanoseconds: 86_400_000_000_000)
                return .notFound
            }
        }
    }
}
#endif
