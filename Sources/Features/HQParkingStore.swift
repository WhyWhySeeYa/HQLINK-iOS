import Foundation

/// 本机「停车拍照」存储（对应 HQLINK_WEB 服务端 parking/ 目录）：
/// 最多 9 张，JPG / PNG / WebP / GIF，图片与元数据保存在 Application Support/hq/parking，
/// 通过 hqapp://local/_parking/<file> 提供给 WebView 显示。
final class HQParkingStore {
    static let shared = HQParkingStore()
    static let maxPhotos = 9
    static let maxBytes = 12 * 1024 * 1024

    private let queue = DispatchQueue(label: "hq.parking")
    private let dir: URL

    private init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        dir = base.appendingPathComponent("hq", isDirectory: true).appendingPathComponent("parking", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    private var metaURL: URL { dir.appendingPathComponent("index.json") }

    // MARK: - 元数据

    private func loadMeta() -> [[String: Any]] {
        guard let data = try? Data(contentsOf: metaURL),
              let obj = try? JSONSerialization.jsonObject(with: data),
              let list = (obj as? [String: Any])?["photos"] as? [[String: Any]] else { return [] }
        return list.filter { p in
            guard let file = p["file"] as? String, isValidFileName(file), let id = p["id"] as? String, !id.isEmpty else { return false }
            return FileManager.default.fileExists(atPath: dir.appendingPathComponent(file).path)
        }
    }

    private func saveMeta(_ list: [[String: Any]]) -> Bool {
        let obj: [String: Any] = ["version": 1, "photos": list]
        guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted]) else { return false }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: metaURL, options: .atomic)
            return true
        } catch { return false }
    }

    private func isValidFileName(_ name: String) -> Bool {
        return name.range(of: #"^p_[a-z0-9]+_[a-f0-9]+\.(jpg|png|webp|gif)$"#, options: .regularExpression) != nil
    }

    private func url(for file: String) -> String {
        return "hqapp://local/_parking/" + (file.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? file)
    }

    private func publicItem(_ p: [String: Any]) -> [String: Any] {
        let file = p["file"] as? String ?? ""
        let nm = p["name"] as? String ?? ""
        return [
            "id": p["id"] as? String ?? "",
            "url": url(for: file),
            "name": nm.isEmpty ? "停车照片" : nm,
            "size": p["size"] as? Int ?? 0,
            "mime": p["mime"] as? String ?? "image/jpeg",
            "ts": p["ts"] as? Double ?? 0
        ]
    }

    private func publicList(_ list: [[String: Any]]) -> [[String: Any]] {
        return list.map { publicItem($0) }
    }

    // MARK: - 图片类型探测

    private func detectImage(_ d: Data) -> (mime: String, ext: String)? {
        let b = [UInt8](d.prefix(12))
        guard b.count >= 12 else { return nil }
        if b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF { return ("image/jpeg", "jpg") }
        if b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47 { return ("image/png", "png") }
        if b[0] == 0x52 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x46 &&
           b[8] == 0x57 && b[9] == 0x45 && b[10] == 0x42 && b[11] == 0x50 { return ("image/webp", "webp") }
        if b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46 && b[3] == 0x38 { return ("image/gif", "gif") }
        return nil
    }

    private func cleanName(_ v: String) -> String {
        var s = v.replacingOccurrences(of: #"[\\/:*?"<>|\r\n\t]+"#, with: " ", options: .regularExpression)
        s = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { s = "停车照片" }
        return String(s.prefix(80))
    }

    // MARK: - 对外接口（bridge）

    func listPayload() -> [String: Any] {
        return queue.sync { () -> [String: Any] in
            ["ok": true, "max": HQParkingStore.maxPhotos, "photos": publicList(loadMeta())]
        }
    }

    func upload(name: String, dataUrl: String) -> [String: Any] {
        return queue.sync { () -> [String: Any] in
            guard let comma = dataUrl.firstIndex(of: ","), dataUrl.hasPrefix("data:") else {
                return ["ok": false, "msg": "图片数据无效"]
            }
            let header = String(dataUrl[dataUrl.index(dataUrl.startIndex, offsetBy: 5)..<comma])
            guard header.contains(";base64") else { return ["ok": false, "msg": "图片数据无效"] }
            let raw = String(dataUrl[dataUrl.index(after: comma)...])
            let b64 = raw.replacingOccurrences(of: #"\s+"#, with: "", options: .regularExpression)
            guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters), !data.isEmpty else {
                return ["ok": false, "msg": "图片内容为空"]
            }
            if data.count > HQParkingStore.maxBytes { return ["ok": false, "msg": "单张图片不能超过 12MB"] }
            guard let info = detectImage(data) else { return ["ok": false, "msg": "仅支持 JPG / PNG / WebP / GIF 图片"] }
            var list = loadMeta()
            if list.count >= HQParkingStore.maxPhotos {
                return ["ok": false, "code": "FULL", "msg": "最多保存 9 张停车照片，请先删除一张"]
            }
            let ms = Int64(Date().timeIntervalSince1970 * 1000)
            let tsPart = String(ms, radix: 36)
            let rv = UInt32.random(in: 0...0xFFFFFF)
            let hex = String(format: "%06x", rv)
            let id = "p_" + tsPart + "_" + hex
            let file = id + "." + info.ext
            let target = dir.appendingPathComponent(file)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try data.write(to: target, options: .atomic)
            } catch {
                return ["ok": false, "msg": "照片保存失败：" + error.localizedDescription]
            }
            let item: [String: Any] = [
                "id": id, "file": file, "name": cleanName(name), "size": data.count,
                "mime": info.mime, "ts": ms
            ]
            list.append(item)
            if !saveMeta(list) {
                try? FileManager.default.removeItem(at: target)
                return ["ok": false, "msg": "照片保存失败：无法写入索引"]
            }
            return ["ok": true, "max": HQParkingStore.maxPhotos, "photo": publicItem(item), "photos": publicList(list)]
        }
    }

    func delete(id: String) -> [String: Any] {
        return queue.sync { () -> [String: Any] in
            let key = id.trimmingCharacters(in: .whitespacesAndNewlines)
            var list = loadMeta()
            if let idx = list.firstIndex(where: { ($0["id"] as? String) == key }) {
                let item = list.remove(at: idx)
                if let file = item["file"] as? String, isValidFileName(file) {
                    try? FileManager.default.removeItem(at: dir.appendingPathComponent(file))
                }
                if !saveMeta(list) { return ["ok": false, "msg": "删除失败：无法写入索引"] }
            }
            return ["ok": true, "max": HQParkingStore.maxPhotos, "photos": publicList(list)]
        }
    }

    /// 由 HQLocalSchemeHandler 读取：只允许停车目录下的合法图片文件名。
    func readFile(_ name: String) -> Data? {
        guard isValidFileName(name) else { return nil }
        return try? Data(contentsOf: dir.appendingPathComponent(name))
    }
}
