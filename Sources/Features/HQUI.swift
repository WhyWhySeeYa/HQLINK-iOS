import UIKit

/// 原生 UI 小工具：Toast、外链、拨号、地图三选一
enum HQUI {
    static func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        for s in scenes {
            if let w = s.windows.first(where: { $0.isKeyWindow }) { return w }
        }
        return scenes.first?.windows.first
    }

    static func topViewController() -> UIViewController? {
        var vc = keyWindow()?.rootViewController
        while let p = vc?.presentedViewController { vc = p }
        return vc
    }

    // MARK: - Toast

    private static let toastTag = 0x4851544F

    static func toast(_ msg: String) {
        guard !msg.isEmpty, let win = keyWindow() else { return }
        win.viewWithTag(toastTag)?.removeFromSuperview()
        let font = UIFont.systemFont(ofSize: 14, weight: .medium)
        let maxW = win.bounds.width - 80
        let textSize = (msg as NSString).boundingRect(
            with: CGSize(width: maxW, height: 300),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: [.font: font], context: nil).size
        let w = min(maxW, ceil(textSize.width)) + 32
        let h = ceil(textSize.height) + 20
        let bg = UIView(frame: CGRect(x: (win.bounds.width - w) / 2, y: win.bounds.height * 0.72 - h / 2, width: w, height: h))
        bg.backgroundColor = UIColor(white: 0.1, alpha: 0.86)
        bg.layer.cornerRadius = 12
        bg.tag = toastTag
        bg.isUserInteractionEnabled = false
        let lbl = UILabel(frame: CGRect(x: 16, y: 10, width: w - 32, height: h - 20))
        lbl.text = msg
        lbl.textColor = .white
        lbl.font = font
        lbl.textAlignment = .center
        lbl.numberOfLines = 0
        bg.addSubview(lbl)
        win.addSubview(bg)
        bg.alpha = 0
        UIView.animate(withDuration: 0.2, animations: {
            bg.alpha = 1
        }) { _ in
            UIView.animate(withDuration: 0.3, delay: 1.6, options: [], animations: {
                bg.alpha = 0
            }) { _ in
                bg.removeFromSuperview()
            }
        }
    }

    // MARK: - 外链 / 拨号

    static func openExternalURL(_ raw: String) {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: t), let scheme = url.scheme?.lowercased(), !scheme.isEmpty else { return }
        if ["javascript", "file", "data"].contains(scheme) { return }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    static func callPhone(_ number: String) {
        let tel = number.filter { "0123456789+".contains($0) }
        guard !tel.isEmpty, let url = URL(string: "tel:" + tel) else { return }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    // MARK: - 地图

    static func percentEncode(_ s: String) -> String {
        var cs = CharacterSet.urlQueryAllowed
        cs.remove(charactersIn: "&=?+#;")
        return s.addingPercentEncoding(withAllowedCharacters: cs) ?? s
    }

    static func openMap(lat: String, lng: String, title: String) {
        guard let la = Double(lat.trimmingCharacters(in: .whitespacesAndNewlines)),
              let ln = Double(lng.trimmingCharacters(in: .whitespacesAndNewlines)),
              (-90.0...90.0).contains(la), (-180.0...180.0).contains(ln), la != 0 || ln != 0 else { return }
        let label = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let name = percentEncode(label.isEmpty ? "目的地" : label)
        var options: [(String, String)] = []
        if let u = URL(string: "iosamap://viewMap?sourceApplication=hqlink&poiname=\(name)&lat=\(la)&lon=\(ln)&dev=0"),
           UIApplication.shared.canOpenURL(u) {
            options.append(("高德地图", u.absoluteString))
        }
        if let u = URL(string: "baidumap://map/marker?location=\(la),\(ln)&title=\(name)&content=\(name)&src=ios.hqlink"),
           UIApplication.shared.canOpenURL(u) {
            options.append(("百度地图", u.absoluteString))
        }
        options.append(("Apple 地图", "https://maps.apple.com/?ll=\(la),\(ln)&q=\(name)"))
        choose(options)
    }

    static func openMapSearch(_ addr: String) {
        let q = addr.trimmingCharacters(in: .whitespacesAndNewlines)
        if q.isEmpty { return }
        let enc = percentEncode(q)
        var options: [(String, String)] = []
        if let u = URL(string: "iosamap://poi?sourceApplication=hqlink&keywords=\(enc)"),
           UIApplication.shared.canOpenURL(u) {
            options.append(("高德地图", u.absoluteString))
        }
        if let u = URL(string: "baidumap://map/geocoder?address=\(enc)&src=ios.hqlink"),
           UIApplication.shared.canOpenURL(u) {
            options.append(("百度地图", u.absoluteString))
        }
        options.append(("Apple 地图", "https://maps.apple.com/?q=\(enc)"))
        choose(options)
    }

    private static func choose(_ options: [(String, String)]) {
        DispatchQueue.main.async {
            if options.count == 1 {
                openExternalURL(options[0].1)
                return
            }
            guard let top = topViewController() else {
                openExternalURL(options[0].1)
                return
            }
            let sheet = UIAlertController(title: "选择地图应用", message: nil, preferredStyle: .actionSheet)
            for (name, link) in options {
                sheet.addAction(UIAlertAction(title: name, style: .default) { _ in openExternalURL(link) })
            }
            sheet.addAction(UIAlertAction(title: "取消", style: .cancel, handler: nil))
            if let pop = sheet.popoverPresentationController {
                pop.sourceView = top.view
                pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
                pop.permittedArrowDirections = []
            }
            top.present(sheet, animated: true)
        }
    }
}
