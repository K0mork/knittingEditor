import UIKit

/// 編み進めモードの全画面で、iPhoneが固定する画面の向き。Web側の`KnitFullScreenOrientation`と同じ値。
enum KnitFullScreenOrientation: String {
    case portrait
    case landscape

    var mask: UIInterfaceOrientationMask {
        switch self {
        case .portrait: return .portrait
        case .landscape: return .landscape
        }
    }

    /// 前面の画面を、許す向きに合わせて回す。`AppDelegate`が返す向きも同時に読み直させる。
    /// 向きを固定できない画面（iPadのマルチタスクなど）では何も起きず、端末の向きに従う。
    @MainActor
    static func apply(_ orientations: UIInterfaceOrientationMask) {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: orientations)) { _ in }
        }
    }
}
