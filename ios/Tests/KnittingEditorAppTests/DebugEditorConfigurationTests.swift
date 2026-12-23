#if DEBUG
import XCTest
@testable import knittingEditor

final class DebugEditorConfigurationTests: XCTestCase {
    func testMissingAndInvalidDelayDoNotInjectConfiguration() {
        XCTAssertNil(DebugEditorConfiguration.userScriptSource(environment: [:]))
        for value in ["-1", "1.5", "NaN", "2147483648", "0;alert(1)"] {
            XCTAssertNil(DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_AUTOSAVE_DELAY_MS": value]))
        }
    }

    func testBridgeSizeAllowlist() {
        for size in ["small", "medium", "large"] {
            XCTAssertTrue(DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_BRIDGE_IO_SIZE": size])?.contains(size) == true)
        }
        XCTAssertNil(DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_BRIDGE_IO_SIZE": "invalid"]))
    }

    func testValidDelayIsInjectedAsNumber() {
        for value in ["0", "400", "3600000", "2147483647"] {
            XCTAssertEqual(
                DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_AUTOSAVE_DELAY_MS": value]),
                "window.knittingEditorDebugConfiguration=Object.freeze({\"autosaveDelayMs\":\(value)});"
            )
        }
    }

    func testAppUpdateFixtureFlagIsInjectedAsBoolean() {
        XCTAssertEqual(
            DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_APP_UPDATE_FIXTURE": "1"]),
            "window.knittingEditorDebugConfiguration=Object.freeze({\"appUpdateFixture\":true});"
        )
        for value in ["", "0", "true", "1;alert(1)"] {
            XCTAssertNil(DebugEditorConfiguration.userScriptSource(environment: ["KNITTING_EDITOR_APP_UPDATE_FIXTURE": value]))
        }
    }

    func testProStoreSetupOnlyAcceptsKnownValues() {
        XCTAssertNil(DebugEditorConfiguration.proStoreSetup(environment: [:]))
        for value in ["purchased", "notPurchased", "restorable", "checking"] {
            XCTAssertEqual(
                DebugEditorConfiguration.proStoreSetup(environment: ["KNITTING_EDITOR_PRO_STORE": value]),
                .init(rawValue: value)
            )
        }
        for value in ["", "Purchased", "purchased ", "free", "pro", "1"] {
            XCTAssertNil(DebugEditorConfiguration.proStoreSetup(environment: ["KNITTING_EDITOR_PRO_STORE": value]))
        }
    }
}

/// `KNITTING_EDITOR_PRO_STORE`で差し替えたフックが、App Storeへ接続せずにテストの状態を作る（#543）。
@MainActor
final class DebugProStoreConfigurationTests: XCTestCase {
    private func configuredStore(_ value: String) -> ProStore {
        let store = ProStore()
        DebugEditorConfiguration.applyProStoreSetup(environment: ["KNITTING_EDITOR_PRO_STORE": value], to: store)
        return store
    }

    func testPurchasedAndNotPurchasedDoNotContactTheStore() async throws {
        for (value, expected) in [("purchased", ProStore.Entitlement.active), ("notPurchased", .notFound)] {
            let store = configuredStore(value)
            let checked = await store.checkEntitlement()
            XCTAssertEqual(checked, expected, value)
            let product = await store.fetchProduct()
            XCTAssertNil(product, value)
            try await store.syncWithAppStore()
        }
    }

    func testRestorableUnlocksOnlyAfterSync() async throws {
        let store = configuredStore("restorable")
        let before = await store.checkEntitlement()
        XCTAssertEqual(before, .notFound)
        let product = await store.fetchProduct()
        XCTAssertNil(product)
        try await store.syncWithAppStore()
        let after = await store.checkEntitlement()
        XCTAssertEqual(after, .active)
    }

    func testCheckingKeepsWaitingUntilCancelled() async {
        let store = configuredStore("checking")
        let product = await store.fetchProduct()
        XCTAssertNil(product)
        let finished = expectation(description: "確認が終わらない")
        finished.isInverted = true
        let check = Task {
            _ = await store.checkEntitlement()
            finished.fulfill()
        }
        await fulfillment(of: [finished], timeout: 0.2)
        check.cancel()
        await check.value
        try? await store.syncWithAppStore()
    }

    func testUnknownSetupLeavesHooksUnchanged() async {
        let store = ProStore()
        var counts = [0, 0, 0]
        store.checkEntitlement = { counts[0] += 1; return .notFound }
        store.fetchProduct = { counts[1] += 1; return nil }
        store.syncWithAppStore = { counts[2] += 1 }
        DebugEditorConfiguration.applyProStoreSetup(environment: ["KNITTING_EDITOR_PRO_STORE": "unknown"], to: store)
        _ = await store.checkEntitlement()
        _ = await store.fetchProduct()
        try? await store.syncWithAppStore()
        XCTAssertEqual(counts, [1, 1, 1])
    }
}
#endif
