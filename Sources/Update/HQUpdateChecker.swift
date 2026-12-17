import Foundation

/// 更新检查：**只认本仓库（WhyWhySeeYa/HQLINK-iOS）的 GitHub Releases**。
/// 版本号规则：tag 形如 v0.0.0.20（与 CFBundleShortVersionString 一致，末段 = CFBundleVersion）。
/// 结果内存缓存 5 分钟（前端每 60s 自动检查一次，避免频繁打 GitHub API 触发未授权限流）。
enum HQUpdateChecker {
    private static let lock = NSLock()
    private static var cachedAt: TimeInterval = 0
    private static var cachedResult: [String: Any]?
    private static let cacheTTL: TimeInterval = 300

    static func check(completion: @escaping ([String: Any]) -> Void) {
        // 命中缓存
        lock.lock()
        if let cached = cachedResult, Date().timeIntervalSince1970 - cachedAt < cacheTTL {
            lock.unlock()
            DispatchQueue.main.async { completion(cached) }
            return
        }
        lock.unlock()

        DispatchQueue.global(qos: .utility).async {
            let curName = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
            let curCode = Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0") ?? 0

            var result: [String: Any]
            if let release = fetchLatestRelease() {
                result = buildResult(release, currentName: curName, currentCode: curCode)
            } else {
                result = ["ok": false, "msg": "无法连接更新服务器"]
            }

            if result["ok"] as? Bool == true {
                lock.lock()
                cachedResult = result
                cachedAt = Date().timeIntervalSince1970
                lock.unlock()
            }
            DispatchQueue.main.async { completion(result) }
        }
    }

    /// GET /repos/WhyWhySeeYa/HQLINK-iOS/releases/latest（未授权 60 次/小时，配合 5 分钟缓存足够）
    private static func fetchLatestRelease() -> [String: Any]? {
        guard let url = URL(string: HQConfig.releasesLatestAPI) else { return nil }
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 8
        cfg.timeoutIntervalForResource = 12
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        let s = URLSession(configuration: cfg)
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        var req = URLRequest(url: url)
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.setValue("HQLINK-iOS/\(name)", forHTTPHeaderField: "User-Agent")

        let sem = DispatchSemaphore(value: 0)
        var bodyData: Data?
        var status = 0
        s.dataTask(with: req) { data, resp, _ in
            bodyData = data
            status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + 12)

        guard status == 200, let data = bodyData else { return nil }
        return (try? JSONSerialization.jsonObject(with: data, options: [])) as? [String: Any]
    }

    private static func buildResult(_ release: [String: Any], currentName: String, currentCode: Int) -> [String: Any] {
        let tag = HQJson.str(release["tag_name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let name = HQJson.str(release["name"])
        let htmlURL = HQJson.str(release["html_url"])
        let body = HQJson.str(release["body"])
        let assets = release["assets"] as? [[String: Any]] ?? []

        var versionName = tag
        if versionName.hasPrefix("v") || versionName.hasPrefix("V") { versionName.removeFirst() }

        let latest = versionNumbers(versionName)
        var current = versionNumbers(currentName)
        if current.isEmpty { current = [0, 0, 0, currentCode] }

        let has = !versionName.isEmpty && !latest.isEmpty && compareVersions(latest, current) > 0

        var o: [String: Any] = [
            "ok": true,
            "currentCode": currentCode,
            "currentName": currentName,
            "hasUpdate": has
        ]
        if has {
            let ipa = assets.first(where: { HQJson.str($0["name"]).lowercased().hasSuffix(".ipa") })
            let size = (ipa?["size"] as? NSNumber)?.int64Value ?? 0
            o["versionCode"] = latest.last ?? currentCode + 1
            o["versionName"] = versionName
            o["url"] = htmlURL.isEmpty ? HQConfig.iosReleasesURL : htmlURL
            o["size"] = size
            // 卡片里的说明文字：优先 release 名称，其次正文首行
            var notes = name
            if notes.isEmpty {
                notes = body.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
                    .first(where: { !$0.isEmpty && !$0.hasPrefix("#") }) ?? ""
            }
            o["notes"] = notes
            o["force"] = false
        }
        return o
    }

    /// "0.0.0.20" → [0, 0, 0, 20]
    private static func versionNumbers(_ s: String) -> [Int] {
        let parts = s.split(separator: ".").map { part -> Int in
            let digits = part.prefix(while: { $0.isNumber })
            return Int(digits) ?? 0
        }
        return parts.isEmpty ? [] : parts.map { $0 }
    }

    private static func compareVersions(_ a: [Int], _ b: [Int]) -> Int {
        let n = max(a.count, b.count)
        for i in 0..<n {
            let x = i < a.count ? a[i] : 0
            let y = i < b.count ? b[i] : 0
            if x != y { return x < y ? -1 : 1 }
        }
        return 0
    }
}
