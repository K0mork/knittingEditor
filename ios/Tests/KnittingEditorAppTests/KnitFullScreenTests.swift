import UIKit
import XCTest
@testable import knittingEditor

/// 編み進めモードの全画面の間だけステータスバーを隠し、Webから指定された画面の向きに固定する。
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

    func testOrientationIsFixedFromKnitOrientationOnly() {
        let (model, recorder) = makeModel()
        XCTAssertEqual(model.supportedOrientations, .all)
        model.knitModeDidChange(active: true)
        model.knitOrientationDidChange(orientation: .landscape)
        XCTAssertEqual(model.supportedOrientations, .landscape)
        // 同じ向きの通知では、画面の向きを変え直さない。
        model.knitOrientationDidChange(orientation: .landscape)
        model.knitOrientationDidChange(orientation: .portrait)
        XCTAssertEqual(model.supportedOrientations, .portrait)
        model.knitOrientationDidChange(orientation: nil)
        XCTAssertEqual(model.supportedOrientations, .all)
        XCTAssertEqual(recorder.calls, [.landscape, .portrait, .all])
        // 全画面の出入りだけでは向きを変えない。
        model.knitOrientationDidChange(orientation: .landscape)
        model.knitFullScreenDidChange(active: true)
        XCTAssertTrue(model.isKnitFullScreen)
        XCTAssertEqual(model.supportedOrientations, .landscape)
        model.knitFullScreenDidChange(active: false)
        XCTAssertFalse(model.isKnitFullScreen)
        XCTAssertEqual(model.supportedOrientations, .landscape)
        XCTAssertEqual(recorder.calls, [.landscape, .portrait, .all, .landscape])
    }

    func testFullScreenWithoutOrientationFollowsTheDevice() {
        let (model, recorder) = makeModel()
        model.knitFullScreenDidChange(active: true)
        XCTAssertTrue(model.isKnitFullScreen)
        XCTAssertEqual(model.supportedOrientations, .all)
        XCTAssertTrue(recorder.calls.isEmpty)
    }

    func testLeavingTheEditorEndsFullScreenAndReleasesOrientationWithoutWaitingForTheWeb() {
        let leaving: [(WebViewModel) -> Void] = [
            { $0.knitModeDidChange(active: false) },
            { $0.webContentDidStartNavigation(to: URL(string: "knitting-editor://app/guide/")) },
            { $0.webContentProcessDidTerminate() }
        ]
        for leave in leaving {
            let (model, recorder) = makeModel()
            model.knitModeDidChange(active: true)
            model.knitFullScreenDidChange(active: true)
            model.knitOrientationDidChange(orientation: .portrait)
            leave(model)
            XCTAssertFalse(model.isKnitFullScreen)
            XCTAssertEqual(model.supportedOrientations, .all)
            XCTAssertEqual(recorder.calls, [.portrait, .all])
        }
    }
}
