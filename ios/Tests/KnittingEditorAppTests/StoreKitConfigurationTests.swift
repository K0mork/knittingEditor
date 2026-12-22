import StoreKitTest
import XCTest

/// 次に流れる`knittingEditorStoreKitTests`のために、StoreKitTestの商品の定義を保存する。
///
/// 一度も定義を保存していないSimulatorでは、`SKTestSession`が保存するより先にStoreKitへつながり、そのアプリの購入だけが
/// Sandboxのまま、サインインを求めて止まる（iOS 27.2）。保存した後に起動したアプリでは起きないので、購入のテストは
/// 別のターゲットに分け、起動し直したアプリで流す。
final class StoreKitConfigurationTests: XCTestCase {
    func testSavesTheConfigurationForTheNextTarget() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "Pro", withExtension: "storekit"))
        try SKTestSession(contentsOf: url).clearTransactions()
    }
}
