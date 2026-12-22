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
        case idle, loadingProduct, purchasing, restoring, pending
        case failed(ProStoreStatus.Failure)
    }

    private(set) var status = ProStoreStatus()
    /// `status`が変わったときに呼ぶ。
    var statusDidChange: (ProStoreStatus) -> Void = { _ in }
    /// テストでは差し替えて、確認や取得が終わる順番を入れ替える。
    var checkEntitlement: () async -> Bool = ProStore.hasVerifiedEntitlement
    var fetchProduct: () async -> Product? = ProStore.proProduct

    private var entitled: Bool? { didSet { publish() } }
    private var product: Product? { didSet { publish() } }
    private var activity = Activity.idle { didSet { publish() } }
    /// 利用権限を最後に決めた、または確認し始めた順番。古い確認の結果で、新しい購入や返金を打ち消さない。
    private var entitlementRevision = 0
    private var updates: Task<Void, Never>?

    var isStarted: Bool { updates != nil }

    /// 購入か復元の途中か。価格の取得は通信が遅いと長引くので、その間も購入と復元は始められる。
    private var isBusy: Bool { activity == .purchasing || activity == .restoring }

    deinit { updates?.cancel() }

    /// 起動時に一度だけ呼ぶ。外部での購入・承認・返金・ファミリー共有の変化を受け取り、利用権限を確認する。
    func start() {
        guard updates == nil else { return }
        updates = Task { [weak self] in
            for await result in Transaction.updates { await self?.apply(result) }
        }
        Task { await refreshEntitlement() }
    }

    /// 価格をまだ取得していなければ取得する。通信が要るので、起動時ではなくWeb側が必要としたときに呼ぶ。
    func loadPrice() async {
        guard product == nil, !isBusy, activity != .loadingProduct else { return }
        activity = .loadingProduct
        let found = await loadProduct() != nil
        // 待っている間に購入や復元を始めていれば、その状態を変えない。
        if activity == .loadingProduct { activity = found ? .idle : .failed(.productUnavailable) }
    }

    func purchase() async {
        guard entitled != true, !isBusy else { return }
        activity = .purchasing
        guard let product = await loadProduct() else {
            activity = .failed(.productUnavailable)
            return
        }
        do {
            switch try await confirmPurchase(of: product) {
            case let .success(result):
                activity = await apply(result) ? .idle : .failed(.unverified)
            case .pending:
                // 待っている間に承認が届いていれば、もう終わっている。
                activity = entitled == true ? .idle : .pending
            case .userCancelled:
                activity = .idle
            @unknown default:
                activity = .idle
            }
        } catch StoreKitError.userCancelled {
            activity = .idle
        } catch {
            activity = .failed(.purchaseFailed)
        }
    }

    /// 利用者が「購入を復元」を押したとき。購入が見つからなければ、`pro`が偽のまま終わる。
    func restore() async {
        guard !isBusy else { return }
        let wasPending = activity == .pending
        activity = .restoring
        var failure: ProStoreStatus.Failure?
        do {
            try await AppStore.sync()
            await refreshEntitlement()
        } catch StoreKitError.userCancelled {
            // App Storeへのサインインを取りやめた。
        } catch {
            failure = .restoreFailed
        }
        if let failure {
            activity = .failed(failure)
        } else {
            activity = wasPending && entitled != true ? .pending : .idle
        }
    }

    func refreshEntitlement() async {
        entitlementRevision += 1
        let revision = entitlementRevision
        let found = await checkEntitlement()
        guard revision == entitlementRevision else { return }
        entitled = found
    }

    /// 検証済みのProの取引を反映し、反映した後に完了させる。対象でない取引は、反映も完了もしない。
    @discardableResult
    func apply(_ result: VerificationResult<Transaction>) async -> Bool {
        guard case let .verified(transaction) = result, Self.isPro(transaction) else { return false }
        if transaction.revocationDate == nil {
            entitlementRevision += 1
            entitled = true
        } else {
            // 返金された取引のほかに、ファミリー共有などの有効な取引が残っていることがある。
            await refreshEntitlement()
        }
        if entitled == true, !isBusy { activity = .idle }
        await transaction.finish()
        return true
    }

    private func loadProduct() async -> Product? {
        if let product { return product }
        // 取得が重なったときに、後から失敗した方で消さない。
        if let found = await fetchProduct() { product = found }
        return product
    }

    nonisolated private static func proProduct() async -> Product? {
        try? await Product.products(for: [productID]).first { $0.type == .nonConsumable }
    }

    private func confirmPurchase(of product: Product) async throws -> Product.PurchaseResult {
        let scenes = UIApplication.shared.connectedScenes
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else {
            return try await product.purchase()
        }
        return try await product.purchase(confirmIn: scene)
    }

    private func publish() {
        var next = ProStoreStatus(pro: entitled, displayPrice: product?.displayPrice)
        switch activity {
        case .idle: next.state = entitled == nil ? .loading : .ready
        case .loadingProduct: next.state = .loading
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
    nonisolated private static func hasVerifiedEntitlement() async -> Bool {
        for await result in Transaction.currentEntitlements {
            if case let .verified(transaction) = result, isPro(transaction), transaction.revocationDate == nil { return true }
        }
        return false
    }
}
