import UIKit

/// 編み進めモードで、iPhoneが固定する画面の向き。Web側の`KnitFullScreenOrientation`と同じ値。
enum KnitOrientation: String {
    case portrait
    case landscape

    var mask: UIInterfaceOrientationMask {
        switch self {
        case .portrait: return .portrait
        case .landscape: return .landscape
        }
    }

    /// `AppDelegate`が返す、許す向きを読み直させる。今の向きが許されなければ、画面はそれだけで回る。
    /// 固定を解くときだけ、端末の向きへ戻すよう求める。固定するときにも求めると、その向きがOSに残り、
    /// iPhone Duoを開いた後に固定を解いても、端末に合わせて回らなくなる（iOS 27.2）。
    @MainActor
    static func apply(_ orientations: UIInterfaceOrientationMask) {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
            guard orientations == .all else { continue }
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: orientations)) { _ in }
        }
    }
}
