import UIKit
import XCTest
@testable import knittingEditor

/// 編み進めモードの全画面の間だけ、ステータスバーを隠し、選ばれた画面の向きに固定する。
@MainActor
final class KnitFullScreenTests: XCTestCase {
    private final class Recorder {
        var calls: [UIInterfaceOrientationMask] = []
    }

    private func makeModel() -> (WebViewModel, Recorder) {
        let model = WebViewModel()
        let recorder = Recorder()
        model.applySupportedOrientations = { recorder.calls.append($0) }
        model.setIdleTimerDisabled = { _ in }
        return (model, recorder)
    }

    func testOrientationIsFixedOnlyWhileFullScreen() {
        let (model, recorder) = makeModel()
        XCTAssertEqual(model.supportedOrientations, .all)
        model.knitModeDidChange(active: true)
        model.knitFullScreenDidChange(active: true, orientation: .landscape)
        XCTAssertTrue(model.isKnitFullScreen)
        XCTAssertEqual(model.supportedOrientations, .landscape)
        // 同じ状態の通知では、画面の向きを変え直さない。
        model.knitFullScreenDidChange(active: true, orientation: .landscape)
        model.knitFullScreenDidChange(active: false, orientation: nil)
        XCTAssertFalse(model.isKnitFullScreen)
        XCTAssertEqual(recorder.calls, [.landscape, .all])
    }

    func testFullScreenWithoutOrientationFollowsTheDevice() {
        let (model, recorder) = makeModel()
        model.knitFullScreenDidChange(active: true, orientation: nil)
        XCTAssertTrue(model.isKnitFullScreen)
        XCTAssertEqual(model.supportedOrientations, .all)
        XCTAssertTrue(recorder.calls.isEmpty)
    }

    func testLeavingTheEditorEndsFullScreenWithoutWaitingForTheWeb() {
        let leaving: [(WebViewModel) -> Void] = [
            { $0.knitModeDidChange(active: false) },
            { $0.webContentDidStartNavigation(to: URL(string: "knitting-editor://app/guide/")) },
            { $0.webContentProcessDidTerminate() }
        ]
        for leave in leaving {
            let (model, recorder) = makeModel()
            model.knitModeDidChange(active: true)
            model.knitFullScreenDidChange(active: true, orientation: .portrait)
            leave(model)
            XCTAssertFalse(model.isKnitFullScreen)
            XCTAssertEqual(recorder.calls, [.portrait, .all])
        }
    }
}
