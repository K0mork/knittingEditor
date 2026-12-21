import Foundation
import XCTest
@testable import knittingEditor

/// 編み進めモード（Pro）の間だけ、アプリが前面にあるときに画面の自動消灯を止める。
@MainActor
final class KnitModeIdleTimerTests: XCTestCase {
    private final class Recorder {
        var calls: [Bool] = []
    }

    private func makeModel() -> (WebViewModel, Recorder) {
        let model = WebViewModel()
        let recorder = Recorder()
        model.setIdleTimerDisabled = { recorder.calls.append($0) }
        return (model, recorder)
    }

    func testIdleTimerStopsOnlyWhileKnittingInTheForeground() {
        let (model, recorder) = makeModel()
        model.knitModeDidChange(active: true)
        XCTAssertTrue(model.isIdleTimerDisabled)
        // 同じ状態の通知では、システムの設定を書き直さない。
        model.knitModeDidChange(active: true)
        model.scenePhaseDidChange(isActive: false)
        XCTAssertFalse(model.isIdleTimerDisabled)
        model.scenePhaseDidChange(isActive: true)
        XCTAssertTrue(model.isIdleTimerDisabled)
        model.knitModeDidChange(active: false)
        XCTAssertFalse(model.isIdleTimerDisabled)
        XCTAssertEqual(recorder.calls, [true, false, true, false])
    }

    func testKnittingInTheBackgroundWaitsForTheForeground() {
        let (model, recorder) = makeModel()
        model.scenePhaseDidChange(isActive: false)
        model.knitModeDidChange(active: true)
        XCTAssertEqual(recorder.calls, [])
        model.scenePhaseDidChange(isActive: true)
        XCTAssertEqual(recorder.calls, [true])
    }

    func testLeavingTheEditorPageRestoresTheIdleTimer() {
        let (model, recorder) = makeModel()
        model.knitModeDidChange(active: true)
        model.webContentDidStartNavigation(to: URL(string: "knitting-local://bundle/guide/index.html"))
        XCTAssertFalse(model.isKnitModeActive)
        // 使い方ページから戻っても、新しい編集画面が`knitMode`を送るまでは止めない。
        model.webContentDidStartNavigation(to: LocalWebSchemeHandler.indexURL)
        model.scenePhaseDidChange(isActive: false)
        model.scenePhaseDidChange(isActive: true)
        XCTAssertEqual(recorder.calls, [true, false])
    }

    func testWebContentTerminationRestoresTheIdleTimer() {
        let (model, recorder) = makeModel()
        model.knitModeDidChange(active: true)
        model.webContentProcessDidTerminate()
        XCTAssertFalse(model.isKnitModeActive)
        XCTAssertEqual(recorder.calls, [true, false])
    }
}
