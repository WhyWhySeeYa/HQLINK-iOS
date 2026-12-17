import Foundation
import Security

/// 网络层：mTLS（client.p12）+ 私有 CA 叶证书固定（pinned_leaf.der），对应 Android Api.client()。
final class HQClient: NSObject, URLSessionDelegate {
    static let shared = HQClient()

    private var identity: SecIdentity?
    private var certChain: [SecCertificate] = []
    private var pinnedLeaf: Data?

    private override init() {
        super.init()
        loadIdentity()
        loadPinnedLeaf()
        // 预热 lazy session，避免多线程首次访问懒加载竞态
        _ = session
        _ = geoSession
        _ = imageSession
    }

    private(set) lazy var session: URLSession = make(timeout: 15, delegate: self)
    private(set) lazy var geoSession: URLSession = make(timeout: 6, delegate: nil)
    private(set) lazy var imageSession: URLSession = make(timeout: 10, delegate: ImageTrustDelegate.shared)

    private func make(timeout: TimeInterval, delegate: URLSessionDelegate?) -> URLSession {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = timeout
        cfg.timeoutIntervalForResource = max(timeout * 2, 20)
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        cfg.urlCache = nil
        cfg.httpShouldSetCookies = false
        cfg.httpCookieAcceptPolicy = .never
        return URLSession(configuration: cfg, delegate: delegate, delegateQueue: nil)
    }

    // MARK: - 证书加载

    private func loadIdentity() {
        guard let res = Bundle.main.resourceURL else { return }
        let url = res.appendingPathComponent("certs/client.p12")
        guard let data = try? Data(contentsOf: url) else { return }
        var items: CFArray?
        let opts = [kSecImportExportPassphrase as String: HQConfig.p12Pass] as CFDictionary
        guard SecPKCS12Import(data as CFData, opts, &items) == errSecSuccess,
              let list = items as? [[String: Any]], let first = list.first else { return }
        if let raw = first[kSecImportItemIdentity as String] {
            identity = (raw as! SecIdentity)
        }
        if let chain = first[kSecImportItemCertChain as String] as? [SecCertificate] {
            certChain = chain
        } else if let id = identity {
            var cert: SecCertificate?
            if SecIdentityCopyCertificate(id, &cert) == errSecSuccess, let c = cert { certChain = [c] }
        }
    }

    private func loadPinnedLeaf() {
        guard let res = Bundle.main.resourceURL else { return }
        let url = res.appendingPathComponent("certs/pinned_leaf.der")
        if let data = try? Data(contentsOf: url) { pinnedLeaf = data }
    }

    // MARK: - URLSessionDelegate

    /// 最近一次 TLS 挑战的处理结果（用于排障，可随错误文案回传 JS）
    private(set) var tlsNote = "-"

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let method = challenge.protectionSpace.authenticationMethod
        if method == NSURLAuthenticationMethodClientCertificate {
            if let id = identity {
                let cred = URLCredential(identity: id, certificates: certChain, persistence: .forSession)
                tlsNote = "client-cert:sent(chain=\(certChain.count))"
                completionHandler(.useCredential, cred)
            } else {
                tlsNote = "client-cert:missing"
                completionHandler(.performDefaultHandling, nil)
            }
            return
        }
        if method == NSURLAuthenticationMethodServerTrust, let trust = challenge.protectionSpace.serverTrust {
            // 1) 系统信任通过（如普通 https）
            if SecTrustEvaluateWithError(trust, nil) {
                tlsNote = "trust:system"
                completionHandler(.useCredential, URLCredential(trust: trust))
                return
            }
            // 2) FAW 私有 CA（且证书 CN=tsp-appgw.faw.cn 与连接域名 fawtsp-appgw.faw.cn 不一致）：
            //    叶证书与内置 pinned_leaf.der 字节一致 → 以该证书为唯一信任锚重设策略（不校 hostname）重新评估，
            //    评估通过后的 trust 才能被 URLSession 接受（等价 Android pinnedTrustManager + hostnameVerifier(true)）
            if let pinned = pinnedLeaf, let leaf = HQClient.leafData(trust), leaf == pinned,
               let pinnedCert = SecCertificateCreateWithData(nil, pinned as CFData),
               HQClient.pinTrust(trust, anchor: pinnedCert) {
                tlsNote = "trust:pinned"
                completionHandler(.useCredential, URLCredential(trust: trust))
                return
            }
            tlsNote = "trust:rejected"
            completionHandler(.cancelAuthenticationChallenge, nil)
            return
        }
        completionHandler(.performDefaultHandling, nil)
    }

    /// 把 challenge 的 serverTrust 重设为「仅信任 pinned 证书 + 不校 hostname」并重新评估
    static func pinTrust(_ trust: SecTrust, anchor: SecCertificate) -> Bool {
        let policy = SecPolicyCreateSSL(true, nil)
        SecTrustSetPolicies(trust, policy)
        SecTrustSetAnchorCertificates(trust, [anchor] as CFArray)
        SecTrustSetAnchorCertificatesOnly(trust, true)
        var err: CFError?
        return SecTrustEvaluateWithError(trust, &err)
    }

    static func leafData(_ trust: SecTrust) -> Data? {
        if let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let first = chain.first {
            return SecCertificateCopyData(first) as Data
        }
        if let first = SecTrustGetCertificateAtIndex(trust, 0) {
            return SecCertificateCopyData(first) as Data
        }
        return nil
    }

    // MARK: - 同步请求助手（仅可在后台线程调用）

    struct RawResponse {
        let data: Data?
        let response: HTTPURLResponse?
        let error: Error?
    }

    func sendSync(_ request: URLRequest, session: URLSession? = nil, timeout: TimeInterval = 30) -> RawResponse {
        let sem = DispatchSemaphore(value: 0)
        var data: Data?
        var resp: HTTPURLResponse?
        var err: Error?
        let task = (session ?? self.session).dataTask(with: request) { d, r, e in
            data = d
            resp = r as? HTTPURLResponse
            err = e
            sem.signal()
        }
        task.resume()
        if sem.wait(timeout: .now() + timeout) == .timedOut {
            task.cancel()
            return RawResponse(data: nil, response: nil, error: URLError(.timedOut))
        }
        return RawResponse(data: data, response: resp, error: err)
    }
}

/// 图片下载专用：部分头像文件挂在 FAW 私有证书域名上，放宽服务器信任校验（等价 Android imageClient 的 trust-all）。
final class ImageTrustDelegate: NSObject, URLSessionDelegate {
    static let shared = ImageTrustDelegate()

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
           let trust = challenge.protectionSpace.serverTrust {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            completionHandler(.performDefaultHandling, nil)
        }
    }
}
