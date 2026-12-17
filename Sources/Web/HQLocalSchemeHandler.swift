import WebKit

/// 把 hqapp://local/... 映射到 App bundle 里的 web/ 目录（替代 Android 的 file:///android_asset/www 与 shouldInterceptRequest）。
final class HQLocalSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL

    override init() {
        if let res = Bundle.main.resourceURL {
            webRoot = res.appendingPathComponent("web").standardizedFileURL
        } else {
            webRoot = URL(fileURLWithPath: "/")
        }
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "hqapp", code: 400, userInfo: nil))
            return
        }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let rel = String(path.drop(while: { $0 == "/" }))
        if rel == "_cache/model.glb" {
            if let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
                let f = dir.appendingPathComponent("hq/model.glb")
                if let data = try? Data(contentsOf: f), !data.isEmpty {
                    let response = URLResponse(url: url, mimeType: "model/gltf-binary", expectedContentLength: data.count, textEncodingName: nil)
                    urlSchemeTask.didReceive(response)
                    urlSchemeTask.didReceive(data)
                    urlSchemeTask.didFinish()
                    return
                }
            }
            urlSchemeTask.didFailWithError(NSError(domain: "hqapp", code: 404, userInfo: nil))
            return
        }
        let fileURL = webRoot.appendingPathComponent(rel).standardizedFileURL
        guard fileURL.path.hasPrefix(webRoot.path + "/") else {
            urlSchemeTask.didFailWithError(NSError(domain: "hqapp", code: 403, userInfo: nil))
            return
        }
        guard let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(NSError(domain: "hqapp", code: 404, userInfo: nil))
            return
        }
        let mime = HQLocalSchemeHandler.mimeType(fileURL.pathExtension.lowercased())
        let isText = mime.hasPrefix("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")
        let response = URLResponse(url: url, mimeType: mime, expectedContentLength: data.count,
                                   textEncodingName: isText ? "utf-8" : nil)
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // 读取是同步的，没有可取消的异步任务
    }

    static func mimeType(_ ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "glb": return "model/gltf-binary"
        case "gltf": return "model/gltf+json"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        case "ttf": return "font/ttf"
        case "mp3": return "audio/mpeg"
        case "mp4": return "video/mp4"
        default: return "application/octet-stream"
        }
    }
}
