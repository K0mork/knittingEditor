import StoreKit
import UIKit

/// Web側へ伝えるProの購入状態（`docs/NATIVE_BRIDGE.md`の「Proの購入状態」）。
struct ProStoreStatus: Equatable {
    enum State: String {
        /// 利用権限を確認しているか、価格を取得している。
        case loading
        case ready
        case purchasing
        case restoring
        /// 承認待ちなど、購入手続きが終わっていない。終わると取引の更新で届く。
        case pending
        case failed
    }

    /// `failed`の理由。利用者に見せる文面はWeb側が選ぶ。
    enum Failure: String {
        case productUnavailable
        case purchaseFailed
        /// 購入は終わったが、取引の署名を検証できなかった。
        case unverified
        case restoreFailed
    }

    static let eventName = "knittingEditorNativeStoreChanged"

    /// Proを使えるか。確認が終わるまでは無い。未購入と決めつけると、保存済みの進み具合を取り違えるため。
    var pro: Bool?
    /// App Storeが返した価格の表記。取得する前と、取得できなかったときは無い。
    var displayPrice: String?
    var state = State.loading
    var failure: Failure?

    var script: String? {
        var detail: [String: Any] = [
            "pro": pro.map { $0 as Any } ?? NSNull(),
            "displayPrice": displayPrice.map { $0 as Any } ?? NSNull(),
            "state": state.rawValue,
        ]
        if let failure { detail["failure"] = failure.rawValue }
        guard let data = try? JSONSerialization.data(withJSONObject: detail, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else { return nil }
        return "window.dispatchEvent(new CustomEvent('\(Self.eventName)',{detail:\(json)}));"
    }
}

/// Pro（買い切り）の購入・復元と、利用権限の確認（#542）。
///
/// 利用権限は、端末内で署名を検証できた取引だけで決め、真偽値としては保存しない。価格の取得とは分けてあり、
/// 価格や購入の処理に失敗しても、確認済みの利用権限は変えない。
@MainActor
final class ProStore {
    nonisolated static let productID = "com.k0mork.knittingEditor.pro"

    private enum Activity: Equatable {
        case idle, purchasing, restoring
        /// 承認待ち。承認されなかったことは届かないので、背面に回った後は`mayHaveEnded`にする。
        case pending(mayHaveEnded: Bool)
        case failed(ProStoreStatus.Failure)
    }

    /// 商品（価格）の取得の状態。取得は一度に1つだけ行い、価格の表示と購入は同じ結果を待つ。
    private enum ProductLoad {
        case notStarted
        case loading(Task<Product?, Never>)
        case loaded(Product)
        case failed
    }

    /// 端末内の取引から分かった利用権限。
    enum Entitlement {
        case active, revoked
        /// Proの取引が無い。買っていないとは限らず、StoreKitが一時的に取引を返せないこともある。
        case notFound
    }

    private(set) var status = ProStoreStatus()
    /// `status`が変わったときに呼ぶ。
    var statusDidChange: (ProStoreStatus) -> Void = { _ in }
    /// テストでは差し替えて、確認や取得が終わる順番を入れ替え、承認待ちの返事を作る。
    var checkEntitlement: () async -> Entitlement = { await ProStore.entitlementOnDevice() }
    var fetchProduct: () async -> Product? = ProStore.proProduct
    /// 復元でApp Storeと同期する。テストでは差し替えて、通信せずに結果を作る。
    var syncWithAppStore: () async throws -> Void = { try await AppStore.sync() }
    var confirmPurchase: (Product) async throws -> Product.PurchaseResult = ProStore.confirmInScene

    private var entitled: Bool? { didSet { publish() } }
    private var productLoad = ProductLoad.notStarted { didSet { publish() } }
    private var activity = Activity.idle { didSet { publish() } }
    /// 利用権限を最後に決めた、または確認し始めた順番。古い確認の結果で、新しい購入や返金を打ち消さない。
    private var entitlementRevision = 0
    private var observers: [Task<Void, Never>] = []

    var isStarted: Bool { !observers.isEmpty }

    /// 購入か復元の途中か。価格の取得は通信が遅いと長引くので、含めない。
    private var isBusy: Bool { activity == .purchasing || activity == .restoring }

    deinit { observers.forEach { $0.cancel() } }

    /// 起動時に一度だけ呼ぶ。外部での購入・承認・返金・ファミリー共有の変化を受け取り、利用権限を確認する。
    func start() {
        guard !isStarted else { return }
        observers = [
            Task { [weak self] in
                for await result in Transaction.updates { await self?.apply(result) }
            },
            Task { [weak self] in
                for await _ in Storefront.updates { self?.storefrontDidChange() }
            },
        ]
        Task { await refreshEntitlement() }
    }

    /// 未購入と判定した後に、もう一度確かめる。起動時に取引を読めなかったときや、別の端末での購入が後から届いたときに、
    /// 起動し直さなくても使えるようにする。
    func recheckUnlessEntitled() async {
        guard isStarted, entitled != true else { return }
        await refreshEntitlement()
    }

    /// 購入の案内を開いたときに呼ぶ。利用権限を確かめ直し、価格をまだ取得していなければ取得する。
    /// 価格の取得には通信が要るので、起動時には行わない。
    func refreshForGuide() async {
        await recheckUnlessEntitled()
        if activity == .pending(mayHaveEnded: true) { activity = .idle }
        await loadProduct()
    }

    /// アプリが背面に回ったとき。支払いの確認で別のアプリへ移ることもあるので、案内を開き直すまでは承認待ちのままにする。
    func didEnterBackground() {
        if activity == .pending(mayHaveEnded: false) { activity = .pending(mayHaveEnded: true) }
    }

    /// App Storeの国が変わったとき。前の国の価格を捨てて取得し直す。利用権限は変えない。
    func storefrontDidChange() {
        switch productLoad {
        case .notStarted, .failed: return
        case .loading, .loaded:
            startLoadingProduct()
            Task { await loadProduct() }
        }
    }

    func purchase() async {
        guard entitled != true, !isBusy else { return }
        activity = .purchasing
        // 購入済みなのに見つけられていなかった人へ、支払いの画面を出さない。
        await refreshEntitlement()
        let outcome = entitled == true ? Activity.idle : await pay()
        // 支払いの途中で、承認や別の端末での購入が届いていることがある。
        activity = entitled == true ? .idle : outcome
    }

    private func pay() async -> Activity {
        guard let product = await loadProduct() else { return .idle }
        do {
            switch try await confirmPurchase(product) {
            case let .success(result): return await apply(result) ? .idle : .failed(.unverified)
            case .pending: return .pending(mayHaveEnded: false)
            case .userCancelled: return .idle
            @unknown default: return .idle
            }
        } catch StoreKitError.userCancelled {
            return .idle
        } catch {
            return .failed(.purchaseFailed)
        }
    }

    /// 利用者が「購入を復元」を押したとき。購入が見つからなければ、`pro`が偽のまま終わる。
    func restore() async {
        guard !isBusy else { return }
        var outcome = Activity.idle
        if case .pending = activity { outcome = activity }
        activity = .restoring
        do {
            try await syncWithAppStore()
        } catch StoreKitError.userCancelled {
            // App Storeへのサインインを取りやめた。
        } catch {
            outcome = .failed(.restoreFailed)
        }
        // App Storeと同期できなくても、端末内の取引は読めることがある。
        await refreshEntitlement()
        activity = entitled == true ? .idle : outcome
    }

    func refreshEntitlement() async {
        entitlementRevision += 1
        let revision = entitlementRevision
        let found = await checkEntitlement()
        guard revision == entitlementRevision else { return }
        switch found {
        case .active: entitled = true
        case .revoked: entitled = false
        // 確認済みの利用権限は、失効を確かめられたときだけ外す。
        case .notFound: if entitled == nil { entitled = false }
        }
        clearNoticeIfEntitled()
    }

    /// 使えるようになったら、承認待ちや前の失敗を伝え続けない。
    private func clearNoticeIfEntitled() {
        if entitled == true, !isBusy { activity = .idle }
    }

    /// 検証済みのProの取引を反映し、反映した後に完了させる。対象でない取引は、反映も完了もしない。
    @discardableResult
    func apply(_ result: VerificationResult<Transaction>) async -> Bool {
        guard case let .verified(transaction) = result, Self.isPro(transaction) else { return false }
        if transaction.revocationDate == nil {
            entitlementRevision += 1
            entitled = true
        } else {
            // 返金された取引のほかに、買い直した取引やファミリー共有の有効な取引が残っていることがある。
            await refreshEntitlement()
        }
        clearNoticeIfEntitled()
        await transaction.finish()
        return true
    }

    private func startLoadingProduct() {
        productLoad = .loading(Task { await fetchProduct() })
    }

    @discardableResult
    private func loadProduct() async -> Product? {
        switch productLoad {
        case .notStarted, .failed: startLoadingProduct()
        case .loading, .loaded: break
        }
        while case let .loading(fetch) = productLoad {
            let found = await fetch.value
            // 待っている間に国が変わっていれば、前の国の商品は使わず、取得し直した結果を待つ。
            guard case let .loading(current) = productLoad, current == fetch else { continue }
            productLoad = found.map(ProductLoad.loaded) ?? .failed
        }
        guard case let .loaded(product) = productLoad else { return nil }
        return product
    }

    nonisolated private static func proProduct() async -> Product? {
        try? await Product.products(for: [productID]).first { $0.type == .nonConsumable }
    }

    private static func confirmInScene(_ product: Product) async throws -> Product.PurchaseResult {
        let scenes = UIApplication.shared.connectedScenes
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else {
            return try await product.purchase()
        }
        return try await product.purchase(confirmIn: scene)
    }

    private func publish() {
        var next = ProStoreStatus(pro: entitled)
        if case let .loaded(product) = productLoad { next.displayPrice = product.displayPrice }
        switch activity {
        case .idle:
            switch productLoad {
            case .loading: next.state = .loading
            case .failed:
                next.state = .failed
                next.failure = .productUnavailable
            case .notStarted, .loaded: next.state = entitled == nil ? .loading : .ready
            }
        case .purchasing: next.state = .purchasing
        case .restoring: next.state = .restoring
        case .pending: next.state = .pending
        case let .failed(failure):
            next.state = .failed
            next.failure = failure
        }
        guard next != status else { return }
        status = next
        statusDidChange(next)
    }

    nonisolated private static func isPro(_ transaction: Transaction) -> Bool {
        transaction.productID == productID && transaction.productType == .nonConsumable
    }

    /// 端末内の検証済みの取引だけを見るので、オフラインでも判定できる。
    ///
    /// 有効な購入があっても`currentEntitlements`が空になるiOSの不具合がある（端末の暦が西暦以外のとき。iOS 26.5で修正）。
    /// 見つからなければ、すべての取引からも探す。`current`はテストで差し替える。
    nonisolated static func entitlementOnDevice(
        current: () async -> [VerificationResult<Transaction>] = { await collect(Transaction.currentEntitlements) }
    ) async -> Entitlement {
        if entitlement(in: await current()) == .active { return .active }
        return entitlement(in: await collect(Transaction.all))
    }

    nonisolated static func entitlement(in results: [VerificationResult<Transaction>]) -> Entitlement {
        var found = Entitlement.notFound
        for case let .verified(transaction) in results where isPro(transaction) {
            if transaction.revocationDate == nil { return .active }
            found = .revoked
        }
        return found
    }

    nonisolated private static func collect(_ transactions: Transaction.Transactions) async -> [VerificationResult<Transaction>] {
        var results: [VerificationResult<Transaction>] = []
        for await result in transactions { results.append(result) }
        return results
    }
}
