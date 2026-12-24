import Foundation

enum NativeBridgeLimits {
    static let maxFileBytes = 128 * 1024 * 1024
}

enum NativeBridgeMessage: Equatable {
    /// `requestID`はWebが結果を待つ書き出しの識別子（#122）。持たないメッセージも受け付け、結果を返さない。
    case exportFile(data: Data, filename: String, mimeType: String, requestID: String?)
    case openBackup
    case webReady
    case commandState(EditorCommandState)
    /// 編み進めモード（Pro）に入った・抜けた。モード中でアプリが前面にある間だけ、画面の自動消灯を止める。
    case knitMode(active: Bool)
    /// 編み進めモードの全画面に入った・終えた。
    case knitFullScreen(active: Bool)
    /// 編み進めモードで固定する画面の向き。持たなければ端末の向きに従う。
    case knitOrientation(orientation: KnitOrientation?)
    /// Proの購入状態を送り直し、価格をまだ取得していなければ取得する。
    case storeStatus
    case storePurchasePro
    case storeRestore

    enum MessageError: Error, Equatable {
        case invalidEnvelope
        case unsupportedVersion
        case unsupportedType
        case invalidFile
        case fileTooLarge
    }

    static func decode(body: Any) -> Result<NativeBridgeMessage, MessageError> {
        let interval = (body as? [String: Any])?["type"] as? String == "exportFile"
            ? BridgeSignposts.begin(BridgeSignposts.exportDecode) : nil
        var decodedBytes = 0
        var measuredMIME = "unknown"
        defer {
            if let interval {
                BridgeSignposts.end(BridgeSignposts.exportDecode, interval, bytes: decodedBytes, mimeType: measuredMIME)
            }
        }
        guard let dictionary = body as? [String: Any],
              let version = dictionary["version"] as? NSNumber else {
            return .failure(.invalidEnvelope)
        }
        guard version.intValue == 1 else {
            return .failure(.unsupportedVersion)
        }
        guard let type = dictionary["type"] as? String else {
            return .failure(.invalidEnvelope)
        }

        switch type {
        case "openBackup":
            return .success(.openBackup)
        case "webReady":
            return .success(.webReady)
        case "storeStatus":
            return .success(.storeStatus)
        case "storePurchasePro":
            return .success(.storePurchasePro)
        case "storeRestore":
            return .success(.storeRestore)
        case "commandState":
            guard let canUndo = dictionary["canUndo"] as? Bool,
                  let canRedo = dictionary["canRedo"] as? Bool else {
                return .failure(.invalidEnvelope)
            }
            // `canEraseSelection`は#428で足した。無い状態を送る古いWeb bundleでも
            // 編集履歴は使えるよう、破壊的な範囲消去だけを選べない既定にする。
            let canEraseSelection: Bool
            if let value = dictionary["canEraseSelection"] {
                guard let flag = value as? Bool else { return .failure(.invalidEnvelope) }
                canEraseSelection = flag
            } else {
                canEraseSelection = false
            }
            return .success(.commandState(EditorCommandState(
                canUndo: canUndo,
                canRedo: canRedo,
                canEraseSelection: canEraseSelection
            )))
        case "knitMode":
            guard let active = dictionary["active"] as? Bool else {
                return .failure(.invalidEnvelope)
            }
            return .success(.knitMode(active: active))
        case "knitFullScreen":
            guard let active = dictionary["active"] as? Bool else {
                return .failure(.invalidEnvelope)
            }
            return .success(.knitFullScreen(active: active))
        case "knitOrientation":
            var orientation: KnitOrientation?
            if let value = dictionary["orientation"] {
                guard let name = value as? String, let known = KnitOrientation(rawValue: name) else {
                    return .failure(.invalidEnvelope)
                }
                orientation = known
            }
            return .success(.knitOrientation(orientation: orientation))
        case "exportFile":
            let requestID = exportRequestID(body: body)
            guard dictionary["id"] == nil || requestID != nil else {
                return .failure(.invalidEnvelope)
            }
            guard let filename = dictionary["filename"] as? String,
                  let mimeType = dictionary["mimeType"] as? String,
                  let encoded = dictionary["dataBase64"] as? String,
                  let data = Data(base64Encoded: encoded, options: []),
                  !data.isEmpty else {
                return .failure(.invalidFile)
            }
            decodedBytes = data.count
            if ["image/png", "application/pdf", "application/gzip"].contains(mimeType) { measuredMIME = mimeType }
            guard data.count <= NativeBridgeLimits.maxFileBytes else {
                return .failure(.fileTooLarge)
            }
            guard let safeFilename = sanitizedFilename(filename),
                  ["image/png", "application/pdf", "application/gzip"].contains(mimeType) else {
                return .failure(.invalidFile)
            }
            return .success(.exportFile(
                data: data,
                filename: safeFilename,
                mimeType: mimeType,
                requestID: requestID
            ))
        default:
            return .failure(.unsupportedType)
        }
    }

    /// `exportFile`の要求IDを取り出す。ファイルの検証に失敗したときも、Webへ結果を返すために使う。
    /// IDはイベントへそのまま載せるので、英数字・`-`・`_`の64文字までに限る。
    static func exportRequestID(body: Any) -> String? {
        guard let dictionary = body as? [String: Any],
              dictionary["type"] as? String == "exportFile",
              let id = dictionary["id"] as? String,
              (1...64).contains(id.count),
              id.unicodeScalars.allSatisfy({ requestIDCharacters.contains($0) }) else {
            return nil
        }
        return id
    }

    private static let requestIDCharacters = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    )

    private static func sanitizedFilename(_ filename: String) -> String? {
        let trimmed = filename.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              trimmed.count <= 180,
              !trimmed.contains("/"),
              !trimmed.contains("\\"),
              !trimmed.contains(".."),
              !trimmed.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
            return nil
        }
        return trimmed
    }
}

/// 書き出しを保存・共有し終えたか、取りやめたかをWebへ返すイベント（#122）。
enum NativeExportResult {
    enum Status: String {
        case completed, cancelled, error
    }

    /// 失敗したときにWebが出す案内（#208）。`guideSection`があれば、Webは使い方ページのその節（`/guide/#…`）を開くボタンを添える。
    struct FailureNotice: Equatable {
        let message: String
        var guideSection: String?
    }

    static let eventName = "knittingEditorNativeExportFinished"

    /// `notice`が無ければ、失敗したときWebは既定の案内を出す。
    static func script(requestID: String, saved: Bool, status: Status? = nil, notice: FailureNotice? = nil) -> String? {
        var detail: [String: Any] = ["id": requestID, "saved": saved]
        if let status { detail["status"] = status.rawValue }
        if let notice {
            detail["message"] = notice.message
            if let guideSection = notice.guideSection { detail["guideSection"] = guideSection }
        }
        guard let jsonData = try? JSONSerialization.data(withJSONObject: detail, options: [.sortedKeys]),
              let json = String(data: jsonData, encoding: .utf8) else { return nil }
        return "window.dispatchEvent(new CustomEvent('\(eventName)',{detail:\(json)}));"
    }
}
