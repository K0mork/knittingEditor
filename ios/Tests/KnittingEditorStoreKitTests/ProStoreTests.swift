import StoreKit
import StoreKitTest
import XCTest
@preconcurrency import WebKit
@testable import knittingEditor

/// StoreKitTestの商品（`Tests/StoreKit/Pro.storekit`）で、購入・復元・返金と利用権限を確かめる（#542）。
/// 新しいSimulatorでは、先に`knittingEditorTests`を流す（`StoreKitConfigurationTests`）。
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

    /// 応答が返らないときに、テスト全体の時間切れまで待たず、止まった操作を示して失敗する。
    private func finish(
        _ what: String, file: StaticString = #filePath, line: UInt = #line, _ operation: @escaping @MainActor () async throws -> Void
    ) async throws {
        var result: Result<Void, Error>?
        Task {
            do {
                try await operation()
                result = .success(())
            } catch {
                result = .failure(error)
            }
        }
        try await waitUntil(what, file: file, line: line) { result != nil }
        try XCTUnwrap(result, file: file, line: line).get()
    }

    private func simulate<API: FailableStoreKitAPI>(_ error: API.Failure?, forAPI api: API) async throws {
        try await finish("失敗の設定") { [session] in try await session?.setSimulatedError(error, forAPI: api) }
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
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, true)
        XCTAssertEqual(store.status.state, .ready)
        XCTAssertNotNil(store.status.displayPrice)
        XCTAssertTrue(recorder.statuses.contains { $0.state == .purchasing }, "購入中であることを伝える")
        try await waitUntil("取引を完了させる") { await self.unfinishedProductIDs().isEmpty }

        // 次の起動では、保存した真偽値ではなく端末内の取引から判定する。
        _ = try await startedStore(pro: true)
        let count = session.allTransactions().count
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(session.allTransactions().count, count, "購入済みなら、もう一度購入しない")
    }

    func testPriceComesFromTheStoreAndItsFailureKeepsTheEntitlement() async throws {
        try await buyBeforeLaunch()
        let (store, _) = try await startedStore(pro: true)
        try await simulate(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .loadProducts)
        try await finish("価格の取得") { await store.refreshForGuide() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .failed, failure: .productUnavailable))

        try await simulate(nil, forAPI: .loadProducts)
        try await finish("価格の取得") { await store.refreshForGuide() }
        let product = try await Product.products(for: [ProStore.productID]).first
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: try XCTUnwrap(product).displayPrice, state: .ready))
    }

    func testPurchaseWithoutTheProductDoesNotUnlock() async throws {
        let (store, _) = try await startedStore()
        try await simulate(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .loadProducts)
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .failed, failure: .productUnavailable))
        XCTAssertTrue(session.allTransactions().isEmpty)
    }

    func testCancelledPurchaseShowsNothing() async throws {
        let (store, _) = try await startedStore()
        try await simulate(.generic(.userCancelled), forAPI: .purchase)
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .ready)
        XCTAssertNil(store.status.failure)
    }

    func testFailedPurchaseCanBeRetried() async throws {
        let (store, _) = try await startedStore()
        try await simulate(.purchase(.productUnavailable), forAPI: .purchase)
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.failure, .purchaseFailed)
        try await simulate(nil, forAPI: .purchase)
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, true)
        XCTAssertEqual(store.status.state, .ready)
    }

    /// StoreKitTestの`askToBuyEnabled`は、承認前の取引を有効な取引として届けることがある（iOS 27.2）。
    /// 承認待ちの返事はここで作り、承認は外部での購入として届ける。
    func testPendingPurchaseUnlocksOnlyAfterApproval() async throws {
        let (store, recorder) = try await startedStore()
        store.confirmPurchase = { _ in .pending }
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .pending)

        try await session.buyProduct(identifier: ProStore.productID)
        try await waitUntil("承認された取引が届く") { store.status.pro == true }
        XCTAssertEqual(store.status.state, .ready)
        try await waitUntil("取引を完了させる") { await self.unfinishedProductIDs().isEmpty }
        XCTAssertEqual(recorder.unlockCount, 1)
    }

    func testRestoreDuringAPendingPurchaseKeepsWaiting() async throws {
        let (store, _) = try await startedStore()
        store.confirmPurchase = { _ in .pending }
        try await finish("購入") { await store.purchase() }
        try await finish("復元") { await store.restore() }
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
        // 起動前の購入は取引の更新として届くとは限らないので、アプリを待たずに完了させてから返金する。
        await transaction.finish()
        try session.refundTransaction(identifier: UInt(transaction.id))
        try await waitUntil("返金を反映する") { store.status.pro == false }
        XCTAssertEqual(store.status.state, .ready)
        _ = try await startedStore(pro: false)
    }

    func testRestoreFindsThePurchase() async throws {
        let (store, recorder) = try await startedStore()
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .ready), "購入が無ければ、未購入のまま終わる")
        XCTAssertTrue(recorder.statuses.contains { $0.state == .restoring })

        // 起動時の確認では見つからなかった購入を、復元で見つける。
        store.checkEntitlement = { .active }
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
    }

    func testFailedRestoreIsReportedOnlyWithoutAPurchase() async throws {
        let (store, _) = try await startedStore()
        let offline = StoreKitError.networkError(URLError(.notConnectedToInternet))
        try await simulate(.generic(offline), forAPI: .appStoreSync)
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .failed, failure: .restoreFailed))
        try await simulate(.generic(.userCancelled), forAPI: .appStoreSync)
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .ready), "サインインの取りやめは失敗として扱わない")

        // 同期できなくても、端末内で見つかれば使える。
        try await simulate(.generic(offline), forAPI: .appStoreSync)
        store.checkEntitlement = { .active }
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
    }

    /// StoreKitが一時的に取引を返せなくても、確認済みのProを取り消さない。失効を確かめられたときだけ外す。
    func testOnlyAConfirmedRevocationTakesProAway() async throws {
        try await buyBeforeLaunch()
        let (store, _) = try await startedStore(pro: true)
        store.checkEntitlement = { .notFound }
        await store.refreshEntitlement()
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
        store.checkEntitlement = { .revoked }
        await store.refreshEntitlement()
        XCTAssertEqual(store.status.pro, false)
    }

    /// 端末の暦によって`currentEntitlements`が空になるiOSの不具合がある。
    func testEntitlementIsFoundWhenCurrentEntitlementsIsEmpty() async throws {
        let missing = await ProStore.entitlementOnDevice(current: { [] })
        XCTAssertEqual(missing, .notFound)
        let transaction = try await buyBeforeLaunch()
        let found = await ProStore.entitlementOnDevice(current: { [] })
        XCTAssertEqual(found, .active)
        try session.refundTransaction(identifier: UInt(transaction.id))
        try await waitUntil("返金を失効として見分ける") { await ProStore.entitlementOnDevice() == .revoked }
    }

    /// 起動時に見つからなかった購入を、前面に戻ったときに確かめ直す。使えている間は確かめ直さない。
    func testReturningToTheAppChecksAgainUntilEntitled() async throws {
        let model = WebViewModel()
        var checks = 0
        var found = ProStore.Entitlement.notFound
        model.proStore.checkEntitlement = { checks += 1; return found }
        await model.proStore.recheckUnlessEntitled()
        XCTAssertEqual(checks, 0, "始める前には確かめない")
        model.proStore.start()
        try await waitUntil("利用権限の確認が終わる") { model.proStore.status.pro == false }
        XCTAssertEqual(checks, 1)

        found = .active
        model.scenePhaseDidChange(isActive: false)
        model.scenePhaseDidChange(isActive: true)
        try await waitUntil("購入を見つける") { model.proStore.status.pro == true }
        XCTAssertEqual(checks, 2)
        model.scenePhaseDidChange(isActive: true)
        await model.proStore.recheckUnlessEntitled()
        XCTAssertEqual(checks, 2)
    }

    /// 購入済みなのに見つけられていなかった人へ、もう一度支払わせない。
    func testPurchaseChecksAgainBeforePaying() async throws {
        let (store, recorder) = try await startedStore()
        store.checkEntitlement = { .active }
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: true, displayPrice: nil, state: .ready))
        XCTAssertTrue(session.allTransactions().isEmpty)
        XCTAssertEqual(recorder.unlockCount, 1)
    }

    func testUnverifiedTransactionDoesNotUnlock() async throws {
        let (store, _) = try await startedStore()
        try await simulate(.verification(.invalidSignature), forAPI: .verification)
        try await finish("購入") { await store.purchase() }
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

    /// 確認に時間がかかっている間に購入が終わったら、古い確認の結果で打ち消さない。
    func testSlowCheckDoesNotUndoAPurchase() async throws {
        let store = ProStore()
        var finishCheck: CheckedContinuation<ProStore.Entitlement, Never>?
        store.checkEntitlement = { await withCheckedContinuation { finishCheck = $0 } }
        store.start()
        try await waitUntil("確認が始まる") { finishCheck != nil }
        store.checkEntitlement = { .notFound }
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.pro, true)
        finishCheck?.resume(returning: .revoked)
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertEqual(store.status.pro, true)
    }

    /// App Storeの国が変わったら、前の国の価格を出さずに取得し直す。利用権限と承認待ちは変えない。
    func testStorefrontChangeReloadsThePrice() async throws {
        let (store, _) = try await startedStore()
        store.confirmPurchase = { _ in .pending }
        try await finish("購入") { await store.purchase() }
        let firstPrice = try XCTUnwrap(store.status.displayPrice)
        XCTAssertEqual(store.status.state, .pending)

        let fetch = store.fetchProduct
        var releaseFetch: CheckedContinuation<Void, Never>?
        store.fetchProduct = {
            await withCheckedContinuation { releaseFetch = $0 }
            return await fetch()
        }
        session.storefront = "USA"
        session.locale = Locale(identifier: "en_US")
        try await waitUntil("新しい国で価格の取得が始まる") { releaseFetch != nil }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .pending))

        store.fetchProduct = fetch
        releaseFetch?.resume()
        try await waitUntil("新しい価格を表示する") { store.status.displayPrice != nil }
        XCTAssertNotEqual(store.status.displayPrice, firstPrice)
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .pending, "価格が届いても承認待ちを隠さない")
    }

    /// 取得の途中で国が変わったら、後から届いた前の国の商品を使わない。
    func testProductOfThePreviousStorefrontIsDropped() async throws {
        let (store, recorder) = try await startedStore()
        let found = await store.fetchProduct()
        let product = try XCTUnwrap(found)
        var fetches: [CheckedContinuation<Product?, Never>] = []
        store.fetchProduct = { await withCheckedContinuation { fetches.append($0) } }
        let loading = Task { await store.refreshForGuide() }
        try await waitUntil("価格の取得が始まる") { fetches.count == 1 }
        store.storefrontDidChange()
        try await waitUntil("新しい国で取得し直す") { fetches.count == 2 }

        fetches[0].resume(returning: product)
        await Task.yield()
        XCTAssertNil(store.status.displayPrice)
        XCTAssertEqual(store.status.state, .loading)
        fetches[1].resume(returning: product)
        await loading.value
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: product.displayPrice, state: .ready))
        XCTAssertEqual(fetches.count, 2)
        XCTAssertFalse(recorder.statuses.contains { $0.failure != nil })
    }

    /// 価格の取得が遅い間に復元し、案内を開き直しても、取得は1つだけにする。価格が届けば購入でき、失敗と伝えない。
    func testOverlappingRequestsShareOnePriceFetch() async throws {
        let (store, recorder) = try await startedStore()
        let found = await store.fetchProduct()
        let product = try XCTUnwrap(found)
        var fetches: [CheckedContinuation<Product?, Never>] = []
        store.fetchProduct = { await withCheckedContinuation { fetches.append($0) } }

        let first = Task { await store.refreshForGuide() }
        try await waitUntil("価格の取得が始まる") { fetches.count == 1 }
        try await finish("復元") { await store.restore() }
        let checked = store.checkEntitlement
        var checks = 0
        store.checkEntitlement = { checks += 1; return await checked() }
        let second = Task { await store.refreshForGuide() }
        try await waitUntil("開き直した案内が確かめ直す") { checks == 1 }

        fetches[0].resume(returning: product)
        await first.value
        await second.value
        XCTAssertEqual(fetches.count, 1)
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: product.displayPrice, state: .ready))
        XCTAssertFalse(recorder.statuses.contains { $0.failure != nil })
    }

    /// 価格が届いても、復元の失敗などほかの失敗を隠さない。
    func testPriceArrivingDoesNotHideRestoreFailure() async throws {
        let (store, _) = try await startedStore()
        let offline = StoreKitError.networkError(URLError(.notConnectedToInternet))
        try await simulate(.generic(offline), forAPI: .appStoreSync)
        try await finish("復元") { await store.restore() }
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, displayPrice: nil, state: .failed, failure: .restoreFailed))

        try await simulate(nil, forAPI: .appStoreSync)
        try await finish("価格の取得") { await store.refreshForGuide() }
        let product = try await Product.products(for: [ProStore.productID]).first
        XCTAssertEqual(
            store.status,
            ProStoreStatus(pro: false, displayPrice: try XCTUnwrap(product).displayPrice, state: .failed, failure: .restoreFailed),
            "価格が届いても復元の失敗を隠さない"
        )
    }

    /// 承認されなかったことは届かない。背面に回った後で案内を開き直したら、待つのをやめる。
    /// 支払いの確認で別のアプリから戻っただけのときと、背面に回らずに開き直したときは、待ったままにする。
    func testDeclinedPurchaseStopsWaitingWhenTheGuideIsOpenedLater() async throws {
        let (store, _) = try await startedStore()
        store.confirmPurchase = { _ in .pending }
        try await finish("購入") { await store.purchase() }
        XCTAssertEqual(store.status.state, .pending)
        try await finish("案内の開き直し") { await store.refreshForGuide() }
        XCTAssertEqual(store.status.state, .pending)

        store.didEnterBackground()
        try await finish("前面に戻ったときの確認") { await store.recheckUnlessEntitled() }
        XCTAssertEqual(store.status.state, .pending)
        try await finish("案内の開き直し") { await store.refreshForGuide() }
        XCTAssertEqual(store.status.pro, false)
        XCTAssertEqual(store.status.state, .ready)
    }

    /// 価格の取得が長引いていても復元と購入を始められ、後から届いた取得の失敗で状態を変えない。
    func testSlowPriceDoesNotBlockRestore() async throws {
        let (store, recorder) = try await startedStore()
        var finishFetch: CheckedContinuation<Product?, Never>?
        store.fetchProduct = { await withCheckedContinuation { finishFetch = $0 } }
        let loading = Task { await store.refreshForGuide() }
        try await waitUntil("価格の取得が始まる") { finishFetch != nil }
        XCTAssertEqual(store.status.state, .loading)

        try await finish("復元") { await store.restore() }
        XCTAssertTrue(recorder.statuses.contains { $0.state == .restoring })
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, state: .loading), "まだ価格を取得している")

        // 取得に失敗したら、押せない「購入」だけを残さず、再試行できるように伝える。
        finishFetch?.resume(returning: nil)
        await loading.value
        XCTAssertEqual(store.status, ProStoreStatus(pro: false, state: .failed, failure: .productUnavailable))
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
        try await finish("購入") { await model.proStore.purchase() }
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
