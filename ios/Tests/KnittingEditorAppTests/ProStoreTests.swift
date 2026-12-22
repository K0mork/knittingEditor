import StoreKit
import StoreKitTest
import XCTest
@preconcurrency import WebKit
@testable import knittingEditor

/// StoreKitTestの商品（`Tests/StoreKit/Pro.storekit`）で、購入・復元・返金と利用権限を確かめる（#542）。
@MainActor
final class ProStoreTests: XCTestCase {
    private static let otherProductID = "com.k0mork.knittingEditor.tests.other"
    private var session: SKTestSession!

    override func setUp() async throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "Pro", withExtension: "storekit"))
        session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
    }

    override func tearDown() async throws {
        session.resetToDefaultState()
        session.clearTransactions()
        session = nil
    }

    /// 起動して、利用権限の確認が終わった状態にする。
    private func startedStore(pro: Bool = false) async throws -> (ProStore, Recorder) {
        let store = ProStore()
        let recorder = Recorder()
        store.statusDidChange = { recorder.statuses.append($0) }
        XCTAssertNil(store.status.pro, "確認が終わるまで、未購入と決めつけない")
        XCTAssertEqual(store.status.state, .loading)
        store.start()
        try await waitUntil("利用権限の確認が終わる") { store.status.pro != nil }
        XCTAssertEqual(store.status, ProStoreStatus(pro: pro, displayPrice: nil, state: .ready))
        return (store, recorder)
    }

    private final class Recorder {
        var statuses: [ProStoreStatus] = []

        /// 使えない状態から使える状態へ変わったと伝えた回数。
        var unlockCount: Int {
            zip([nil] + statuses.map(\.pro), statuses.map(\.pro)).filter { $0 != true && $1 == true }.count
        }
    }

    private func waitUntil(
        _ what: String, file: StaticString = #filePath, line: UInt = #line, _ condition: () async -> Bool
    ) async throws {
        // `clearTransactions`の反映と購入が重なると、StoreKitTestは「取引なし」を15秒間キャッシュする（iOS 27.2）。
        let deadline = Date(timeIntervalSinceNow: 40)
        while Date() < deadline {
            if await condition() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail("時間内に終わらない: \(what)", file: file, line: line)
    }

    /// 起動する前に購入しておく。購入の直後は、アプリからまだ見えないことがある。
    @discardableResult
    private func buyBeforeLaunch() async throws -> Transaction {
        let transaction = try await session.buyProduct(identifier: ProStore.productID)
        try await waitUntil("購入がアプリから見える") {
            for await result in Transaction.currentEntitlements where result.unsafePayloadValue.id == transaction.id { return true }
            return false
        }
        return transaction
    }

    private func unfinishedProductIDs() async -> [String] {
        var ids: [String] = []
        for await result in Transaction.unfinished { ids.append(result.unsafePayloadValue.productID) }
        return ids
    }

    func testPurchaseUnlocksAndFinishesTheTransaction() async throws {
        let (store, recorder) = try await startedStore()
        await store.purchase()
        XCTAssertEqual(store.status.pro, true)
        XCTAssertEqual(store.status.state, .ready)
        XCTAssertNotNil(store.status.displayPrice)
        XCTAssertTrue(recorder.statuses.contains { $0.state == .purchasing }, "購入中であることを伝える")
        try await waitUntil("取引を完了させる") { await self.unfinishedProductIDs().isEmpty }

        // 次の起動では、保存した真偽値ではなく端末内の取引から判定する。
        _ = try await startedStore(pro: true)
        let count = session.allTransactions().count
        await store.purchase()
        XCTAssertEqual(session.allTransactions().count, count, "購入済みなら、もう一度購入しない")
    }

    func testPriceComesFromTheStoreAndItsFailureKeepsTheEntitlement() async throws {
        try await buyBeforeLaunch()
        let (store, _) = try await startedStore(pro: true)
        try await session.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .loadProducts)
        await store.loadPrice()
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .failed, failure: .productUnavailable))

        try await session.setSimulatedError(nil, forAPI: .loadProducts)
        await store.loadPrice()
        let product = try await Product.products(for: [ProStore.productID]).first
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: try XCTUnwrap(product).displayPrice, state: .ready))
    }

    func testPurchaseWithoutTheProductDoesNotUnlock() async throws {
        let (store, _) = try await startedStore()
        try await session.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .loadProducts)
        await store.purchase()
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .failed, failure: .productUnavailable))
        XCTAssertTrue(session.allTransactions().isEmpty)
    }

    func testCancelledPurchaseShowsNothing() async throws {
        let (store, _) = try await startedStore()
        try await session.setSimulatedError(.generic(.userCancelled), forAPI: .purchase)
        await store.purchase()
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .ready)
        XCTAssertNil(store.status.failure)
    }

    func testFailedPurchaseCanBeRetried() async throws {
        let (store, _) = try await startedStore()
        try await session.setSimulatedError(.purchase(.productUnavailable), forAPI: .purchase)
        await store.purchase()
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.failure, .purchaseFailed)
        try await session.setSimulatedError(nil, forAPI: .purchase)
        await store.purchase()
        XCTAssertEqual(store.status.pro, true)
        XCTAssertEqual(store.status.state, .ready)
    }

    func testPendingPurchaseUnlocksOnlyAfterApproval() async throws {
        session.askToBuyEnabled = true
        let (store, recorder) = try await startedStore()
        await store.purchase()
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .pending)
        let pending = try XCTUnwrap(session.allTransactions().first { $0.pendingAskToBuyConfirmation })
        try session.approveAskToBuyTransaction(identifier: pending.identifier)
        try await waitUntil("承認された取引が届く") { store.status.pro == true }
        XCTAssertEqual(store.status.state, .ready)
        try await waitUntil("取引を完了させる") { await self.unfinishedProductIDs().isEmpty }
        XCTAssertEqual(recorder.unlockCount, 1)
    }

    func testRestoreDuringAPendingPurchaseKeepsWaiting() async throws {
        session.askToBuyEnabled = true
        let (store, _) = try await startedStore()
        await store.purchase()
        // StoreKitTestは、承認待ちの取引を復元の後に有効な取引として返す（iOS 27.2）。ここでは見つからなかった場合を確かめる。
        store.checkEntitlement = { false }
        await store.restore()
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .pending)
    }

    /// 別の端末での購入などが届く。同じ取引が重ねて届いても、一度だけ伝える。
    func testPurchasesFromOutsideUnlockOnce() async throws {
        let (store, recorder) = try await startedStore()
        try await session.buyProduct(identifier: ProStore.productID)
        try await waitUntil("外部での購入を反映する") { store.status.pro == true }
        let latest = await Transaction.latest(for: ProStore.productID)
        let applied = await store.apply(try XCTUnwrap(latest))
        XCTAssertTrue(applied)
        try await waitUntil("取引を完了させる") { await self.unfinishedProductIDs().isEmpty }
        XCTAssertEqual(recorder.unlockCount, 1)
        XCTAssertEqual(recorder.statuses.last, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
    }

    func testRefundRevokesTheEntitlement() async throws {
        let transaction = try await buyBeforeLaunch()
        let (store, _) = try await startedStore(pro: true)
        try session.refundTransaction(identifier: UInt(transaction.id))
        try await waitUntil("返金を反映する") { store.status.pro == false }
        XCTAssertEqual(store.status.state, .ready)
        _ = try await startedStore(pro: false)
    }

    func testRestoreFindsThePurchase() async throws {
        let (store, recorder) = try await startedStore()
        await store.restore()
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .ready), "購入が無ければ、未購入のまま終わる")
        XCTAssertTrue(recorder.statuses.contains { $0.state == .restoring })

        // 起動時の確認では見つからなかった購入を、復元で見つける。
        store.checkEntitlement = { true }
        await store.restore()
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
    }

    func testFailedRestoreKeepsTheEntitlement() async throws {
        try await buyBeforeLaunch()
        let (store, _) = try await startedStore(pro: true)
        try await session.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .appStoreSync)
        await store.restore()
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .failed, failure: .restoreFailed))
        try await session.setSimulatedError(.generic(.userCancelled), forAPI: .appStoreSync)
        await store.restore()
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready), "サインインの取りやめは失敗として扱わない")
    }

    func testUnverifiedTransactionDoesNotUnlock() async throws {
        let (store, _) = try await startedStore()
        try await session.setSimulatedError(.verification(.invalidSignature), forAPI: .verification)
        await store.purchase()
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.failure, .unverified)
        _ = try await startedStore(pro: false)
    }

    func testAnotherProductNeitherUnlocksNorIsFinished() async throws {
        let (store, _) = try await startedStore()
        try await session.buyProduct(identifier: Self.otherProductID)
        try await waitUntil("別の商品の取引が残る") { await self.unfinishedProductIDs() == [Self.otherProductID] }
        await store.refreshEntitlement()
        XCTAssertEqual(store.status.pro, false)
        _ = try await startedStore(pro: false)
    }

    /// 確認に時間がかかっている間に購入が終わったら、古い確認の結果（未購入）で打ち消さない。
    func testSlowCheckDoesNotUndoAPurchase() async throws {
        let store = ProStore()
        var finishCheck: CheckedContinuation<Bool, Never>?
        store.checkEntitlement = { await withCheckedContinuation { finishCheck = $0 } }
        store.start()
        try await waitUntil("確認が始まる") { finishCheck != nil }
        await store.purchase()
        XCTAssertEqual(store.status.pro, true)
        finishCheck?.resume(returning: false)
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertEqual(store.status.pro, true)
    }

    /// 価格の取得が長引いていても復元と購入を始められ、後から届いた取得の失敗で状態を変えない。
    func testSlowPriceDoesNotBlockRestoreOrPurchase() async throws {
        let (store, recorder) = try await startedStore()
        let fetch = store.fetchProduct
        for purchasing in [false, true] {
            var finishFetch: CheckedContinuation<Product?, Never>?
            store.fetchProduct = { await withCheckedContinuation { finishFetch = $0 } }
            let loading = Task { await store.loadPrice() }
            try await waitUntil("価格の取得が始まる") { finishFetch != nil }
            XCTAssertEqual(store.status.state, .loading)

            if purchasing {
                store.fetchProduct = fetch
                await store.purchase()
            } else {
                await store.restore()
                XCTAssertTrue(recorder.statuses.contains { $0.state == .restoring })
            }
            let settled = store.status
            XCTAssertEqual(settled.pro, purchasing)
            XCTAssertEqual(settled.state, .ready)

            finishFetch?.resume(returning: nil)
            await loading.value
            XCTAssertEqual(store.status, settled)
        }
    }

    private final class Message: WKScriptMessage {
        private let type: String
        init(_ type: String) { self.type = type }
        override var name: String { WebViewContainer.Coordinator.messageHandlerName }
        override var body: Any { ["version": 1, "type": type] }
    }

    func testMessagesFromTheEditorReachTheStore() async throws {
        let model = WebViewModel()
        let webView = WKWebView(frame: .zero)
        var scripts: [String] = []
        model.evaluateScript = { _, script in scripts.append(script) }
        model.attach(webView)
        model.proStore.start()
        try await waitUntil("利用権限の確認が終わる") { model.proStore.status.pro != nil }
        model.webContentDidBecomeReady()
        let ready = try XCTUnwrap(scripts.last)
        let coordinator = WebViewContainer.Coordinator(model: model)
        let send = { coordinator.userContentController(WKUserContentController(), didReceive: Message($0)) }

        scripts.removeAll()
        send("storeStatus")
        XCTAssertEqual(scripts, [ready], "今の状態をすぐ送り直す")
        try await waitUntil("価格を取得する") { model.proStore.status.displayPrice != nil }
        XCTAssertEqual(model.proStore.status.pro, false)

        scripts.removeAll()
        send("storeRestore")
        try await waitUntil("復元が終わる") { scripts.count >= 2 && model.proStore.status.state == .ready }
        XCTAssertTrue(scripts[0].contains("restoring"))
        XCTAssertEqual(model.proStore.status.pro, false)

        send("storePurchasePro")
        try await waitUntil("購入が終わる") { model.proStore.status.pro == true && model.proStore.status.state == .ready }
    }

    func testStatusReachesTheEditorAfterItIsReadyAndAfterReload() async throws {
        let model = WebViewModel()
        let webView = WKWebView(frame: .zero)
        var scripts: [String] = []
        model.evaluateScript = { _, script in scripts.append(script) }
        model.attach(webView)
        model.proStore.start()
        try await waitUntil("利用権限の確認が終わる") { model.proStore.status.pro != nil }
        XCTAssertEqual(scripts, [], "編集画面の準備ができるまで送らない")

        model.webContentDidBecomeReady()
        XCTAssertEqual(scripts, [
            "window.dispatchEvent(new CustomEvent('knittingEditorNativeStoreChanged',"
                + "{detail:{\"displayPrice\":null,\"pro\":false,\"state\":\"ready\"}}));",
        ])
        await model.proStore.purchase()
        let purchased = try XCTUnwrap(model.proStore.status.script)
        XCTAssertEqual(scripts.last, purchased, "変わったら送る")

        model.webContentDidStartNavigation(to: LocalWebSchemeHandler.indexURL)
        scripts.removeAll()
        model.webContentDidBecomeReady()
        XCTAssertEqual(scripts, [purchased], "読み直した画面へ、最新の状態を一度だけ送る")
    }

    func testFailureReasonIsSentToTheEditor() {
        let status = ProStoreStatus(pro: true, displayPrice: "¥1", state: .failed, failure: .restoreFailed)
        XCTAssertEqual(
            status.script,
            "window.dispatchEvent(new CustomEvent('knittingEditorNativeStoreChanged',"
                + "{detail:{\"displayPrice\":\"¥1\",\"failure\":\"restoreFailed\",\"pro\":true,\"state\":\"failed\"}}));"
        )
        XCTAssertTrue(ProStoreStatus().script?.contains("\"pro\":null") == true)
    }
}
