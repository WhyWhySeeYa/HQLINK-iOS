import Foundation

/// 更新检查：清单与 Android Updater.checkSync() 相同（hqlink-upd.surge.sh/update.json）。
/// iOS 策略（方案 A）：只比较版本；downloadUpdate 由 HQBridge 打开 GitHub Releases 页。
enum HQUpdateChecker {
    static func check(completion: @escaping ([String: Any]) -> Void) {
        DispatchQueue.global(qos: .utility).async {
            let curCode = Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0") ?? 0
            let curName = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""

            let cfg = URLSessionConfiguration.ephemeral
            cfg.timeoutIntervalForRequest = 8
            cfg.timeoutIntervalForResource = 12
            cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
            let s = URLSession(configuration: cfg)
            guard let url = URL(string: HQConfig.manifestURL) else {
                DispatchQueue.main.async { completion(["ok": false, "msg": "无效更新地址"]) }
                return
            }
            var req = URLRequest(url: url)
            req.setValue("HQLINK/update", forHTTPHeaderField: "User-Agent")
            req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")

            let sem = DispatchSemaphore(value: 0)
            var bodyData: Data?
            var status = 0
            s.dataTask(with: req) { data, resp, _ in
                bodyData = data
                status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                sem.signal()
            }.resume()
            _ = sem.wait(timeout: .now() + 12)

            if status == 200, let data = bodyData, var text = String(data: data, encoding: .utf8) {
                if let r = text.range(of: "{") { text = String(text[r.lowerBound...]) }
                if let m = HQJson.object(text) {
                    let code = (m["versionCode"] as? NSNumber)?.intValue ?? 0
                    let urlStr = HQJson.str(m["url"])
                    let has = code > curCode && !urlStr.isEmpty
                    var o: [String: Any] = [
                        "ok": true,
                        "currentCode": curCode,
                        "currentName": curName,
                        "hasUpdate": has
                    ]
                    if has {
                        o["versionCode"] = code
                        let vn = HQJson.str(m["versionName"])
                        o["versionName"] = vn.isEmpty ? String(code) : vn
                        o["url"] = urlStr
                        o["size"] = (m["size"] as? NSNumber)?.int64Value ?? 0
                        o["notes"] = HQJson.str(m["notes"])
                        o["force"] = (m["force"] as? Bool) ?? false
                    }
                    DispatchQueue.main.async { completion(o) }
                    return
                }
            }
            DispatchQueue.main.async {
                completion(["ok": false, "msg": "无法连接更新服务器"])
            }
        }
    }
}
