import UIKit
import WebKit

/// 全屏 WKWebView 容器（对应 Android MainActivity：加载 assets/www/index.html + HQ 桥 + 生命周期钩子）
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, UIGestureRecognizerDelegate {
    private static let bgColor = UIColor(red: 237.0 / 255.0, green: 241.0 / 255.0, blue: 248.0 / 255.0, alpha: 1)

    private var webView: WKWebView!
    private let bridge = HQBridge()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = WebViewController.bgColor

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(HQLocalSchemeHandler(), forURLScheme: "hqapp")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.userContentController.add(bridge, name: "hq")
        config.userContentController.addUserScript(WKUserScript(source: HQBridge.shimJS,
                                                                injectionTime: .atDocumentStart,
                                                                forMainFrameOnly: true))

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = WebViewController.bgColor
        webView.scrollView.backgroundColor = WebViewController.bgColor
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.overrideUserInterfaceStyle = .light
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        bridge.webView = webView

        view.addSubview(webView)
        webView.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        // iOS 没有系统返回键：保留左缘右滑触发页面自身 __onBack（关闭弹层/返回上一页）
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(onEdgePan(_:)))
        edge.edges = .left
        edge.delegate = self
        view.addGestureRecognizer(edge)

        NotificationCenter.default.addObserver(self, selector: #selector(onKeyboard(_:)),
                                               name: UIResponder.keyboardWillChangeFrameNotification, object: nil)

        webView.load(URLRequest(url: URL(string: HQConfig.webEntry)!))
        HQApi.shared.calibrateClock()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    override var prefersStatusBarHidden: Bool { false }
    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    // MARK: - 生命周期

    func notifyResume() {
        webView?.evaluateJavaScript("window.__onResume&&window.__onResume()", completionHandler: nil)
    }

    @objc private func onEdgePan(_ g: UIScreenEdgePanGestureRecognizer) {
        guard g.state == .ended else { return }
        webView?.evaluateJavaScript("(window.__onBack&&window.__onBack())?'1':'0'", completionHandler: nil)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        return true
    }

    @objc private func onKeyboard(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let end = view.convert(frame, from: nil)
        let overlap = max(0, view.bounds.maxY - end.minY)
        webView.scrollView.contentInset.bottom = overlap
        webView.scrollView.verticalScrollIndicatorInsets.bottom = overlap
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() else {
            decisionHandler(.allow)
            return
        }
        if scheme == "hqapp" || scheme == "about" || scheme == "blob" || scheme == "data" {
            decisionHandler(.allow)
            return
        }
        if navigationAction.targetFrame?.isMainFrame == true {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    // MARK: - WKUIDelegate

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
