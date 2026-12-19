import UIKit
import WebKit

/// JS 桥：对应 Android MainActivity.Bridge（35 个 @JavascriptInterface 方法）。
/// JS 侧 `call(method, ...args, cbId)` 最终通过 `window.HQ.<method>(..., cbId)` 进入这里；
/// 结果用 `window.__native(cbId, payload)` 回传（payload 的类型与 Android 各方法返回值一致）。
final class HQBridge: NSObject, WKScriptMessageHandler {
    weak var webView: WKWebView?
    private let api = HQApi.shared
    private let store = HQStore.shared

    private var scanCbId: String?
    private var qrPickCbId: String?
    private var avatarCbId: String?

    /// documentStart 注入的 shim：把 window.HQ 变成「任意方法名 → postMessage」的 Proxy
    static let shimJS = """
    (function () {
      function send(m, a) {
        try { window.webkit.messageHandlers.hq.postMessage({ m: m, a: a }); } catch (e) {}
      }
      window.HQ = new Proxy({}, {
        get: function (t, p) {
          if (p === 'then' || typeof p !== 'string') return undefined;
          return function () { send(p, Array.prototype.slice.call(arguments)); };
        }
      });
      window.__HQ_PLATFORM = 'ios';
    })();
    """

    // MARK: - 消息入口

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "hq",
              let body = message.body as? [String: Any],
              let m = body["m"] as? String else { return }
        let args = body["a"] as? [Any] ?? []
        DispatchQueue.main.async { self.dispatch(m, args) }
    }

    // MARK: - 参数 / 回传

    private func s(_ a: [Any], _ i: Int) -> String {
        guard i < a.count else { return "" }
        if let v = a[i] as? String { return v }
        if let v = a[i] as? NSNumber { return v.stringValue }
        return ""
    }

    private func eval(_ js: String) {
        guard let wv = webView else { return }
        DispatchQueue.main.async { wv.evaluateJavaScript(js, completionHandler: nil) }
    }

    /// 回传任意 JSON 值（对象 → JS 对象；字符串 → JS 字符串，用于 boot/exportSession 等原本同步返回 String 的方法）
    private func reply(_ cbId: String, _ value: Any) {
        guard !cbId.isEmpty else { return }
        let lit = HQJson.literal(value)
        let idLit = HQJson.literal(cbId)
        eval("window.__native&&window.__native(\(idLit),\(lit))")
    }

    // MARK: - 分发

    private func dispatch(_ m: String, _ a: [Any]) {
        switch m {
        case "boot":
            reply(s(a, 0), store.bootPayload())

        case "cloudProfile":
            let cb = s(a, 0)
            api.hqProfile { [weak self] r in self?.handleCloudProfile(r, cb) }

        case "saveProfile":
            handleSaveProfile(s(a, 0), s(a, 1), s(a, 2))

        case "sendCode":
            let cb = s(a, 1)
            api.sendCode(s(a, 0)) { [weak self] r in self?.reply(cb, r.dict()) }

        case "login":
            let phone = s(a, 0)
            let cb = s(a, 2)
            api.login(s(a, 0), s(a, 1)) { [weak self] r in self?.handleLogin(phone: phone, r: r, cb: cb) }

        case "logout":
            store.clearLogin()

        case "pickAvatar":
            let cb = s(a, 0)
            avatarCbId = cb
            guard let top = HQUI.topViewController() else {
                avatarCbId = nil
                reply(cb, ["ok": false, "msg": "无法打开相册"])
                return
            }
            ImagePicker.pick(from: top) { [weak self] image in
                self?.finishPickAvatar(image)
            }

        case "setPhone":
            handleSetPhone(s(a, 0), s(a, 1))

        case "exportSession":
            handleExportSession(s(a, 0))

        case "importSession":
            reply(s(a, 2), handleImportSession(s(a, 0), s(a, 1)))

        case "copyText":
            UIPasteboard.general.string = s(a, 0)
            HQUI.toast("已复制到剪贴板")

        case "hqRequest":
            let cb = s(a, 3)
            api.hqRequest(s(a, 0), s(a, 1), s(a, 2)) { [weak self] r in self?.reply(cb, r.dict()) }

        case "openUrl":
            HQUI.openExternalURL(s(a, 0))

        case "snapshot":
            let cb = s(a, 0)
            api.snapshot { [weak self] r in self?.reply(cb, r.dict()) }

        case "location":
            let cb = s(a, 0)
            api.location { [weak self] r in self?.reply(cb, r.dict()) }

        case "regeo":
            let cb = s(a, 2)
            api.reverseGeocode(s(a, 0), s(a, 1)) { [weak self] r in self?.reply(cb, r.dict()) }

        case "vhl":
            let cb = s(a, 0)
            api.vhlInfo { [weak self] r in self?.reply(cb, r.dict()) }

        case "vehicleInfo":
            let cb = s(a, 0)
            api.vehicleInfo { [weak self] r in self?.reply(cb, r.dict()) }

        case "driveSta":
            let cb = s(a, 0)
            api.driveSta { [weak self] r in self?.reply(cb, r.dict()) }

        case "driveHistory":
            let cb = s(a, 0)
            api.driveHistory { [weak self] r in self?.reply(cb, r.dict()) }

        case "driveSummary":
            let cb = s(a, 1)
            api.driveSummary(s(a, 0)) { [weak self] r in self?.reply(cb, r.dict()) }

        case "driveList":
            let cb = s(a, 2)
            api.driveList(Int(s(a, 0)) ?? 1, Int(s(a, 1)) ?? 10) { [weak self] r in self?.reply(cb, r.dict()) }

        case "parking":
            let cb = s(a, 0)
            api.parkingPhoto { [weak self] r in self?.reply(cb, r.dict()) }

        case "setPin":
            store.setPin(s(a, 0))

        case "setVin":
            store.setVin(s(a, 0))

        case "parkPhotoList":
            let cb = s(a, 0)
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let r = HQParkingStore.shared.listPayload()
                DispatchQueue.main.async { self?.reply(cb, r) }
            }

        case "parkPhotoUpload":
            let name = s(a, 0), dataUrl = s(a, 1), cb = s(a, 2)
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let r = HQParkingStore.shared.upload(name: name, dataUrl: dataUrl)
                DispatchQueue.main.async { self?.reply(cb, r) }
            }

        case "parkPhotoDelete":
            let id = s(a, 0), cb = s(a, 1)
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let r = HQParkingStore.shared.delete(id: id)
                DispatchQueue.main.async { self?.reply(cb, r) }
            }

        case "sendPinCode":
            let cb = s(a, 0)
            api.sendPinCode { [weak self] r in self?.reply(cb, r.dict()) }

        case "resetOfficialPin":
            let code = s(a, 0), pin = s(a, 1), cb = s(a, 2)
            api.resetOfficialPin(code, pin) { [weak self] r in
                guard let self = self else { return }
                var o = r.dict()
                if r.ok {
                    let clean = pin.filter { "0123456789".contains($0) }
                    self.store.setPin(clean)
                    o["msg"] = "官方安全密码已修改"
                    o["pin"] = clean
                }
                self.reply(cb, o)
            }

        case "openMap":
            HQUI.openMap(lat: s(a, 0), lng: s(a, 1), title: s(a, 2))

        case "openMapSearch":
            HQUI.openMapSearch(s(a, 0))

        case "callPhone":
            HQUI.callPhone(s(a, 0))

        case "toast":
            HQUI.toast(s(a, 0))

        case "checkUpdate":
            let cb = s(a, 0)
            HQUpdateChecker.check { [weak self] o in self?.reply(cb, o) }

        case "downloadUpdate":
            // 方案 A：iOS 无法应用内安装，打开本仓库 Release 页面（url 由 checkUpdate 从 GitHub Releases 取得）
            let cb = s(a, 1)
            let releaseURL = s(a, 0)
            HQUI.openExternalURL(releaseURL.isEmpty ? HQConfig.iosReleasesURL : releaseURL)
            reply(cb, ["ok": false, "msg": "iOS 版请在浏览器中下载并手动安装新版本"])

        case "installUpdate":
            reply(s(a, 0), ["ok": false, "msg": "iOS 版不支持应用内安装"])

        case "makeQr":
            reply(s(a, 1), QRCodeImage.pngBase64(s(a, 0), size: 720))

        case "scanQr":
            scanCbId = s(a, 0)
            startScan()

        case "pickQrImage":
            qrPickCbId = s(a, 0)
            startPickQrImage()

        case "control":
            handleControl(op: s(a, 0), opType: s(a, 1), ext: s(a, 2), cb: s(a, 3))

        case "controlFast":
            // 快速确认：服务端受理即回传，最终执行结果由后台轮询调用 window.__controlResult
            handleControl(op: s(a, 0), opType: s(a, 1), ext: s(a, 2), cb: s(a, 3), fast: true)

        case "controlAir":
            handleControl(op: s(a, 0), opType: s(a, 1), ext: s(a, 2), cb: s(a, 3), air: true)

        case "controlOfficial":
            handleControl(op: s(a, 0), opType: s(a, 1), ext: s(a, 2), cb: s(a, 3), official: true)

        case "controlWidget":
            handleControl(op: s(a, 0), opType: s(a, 1), ext: s(a, 2), cb: s(a, 3), widget: true)

        case "notify":
            // 本地通知：args = [title, body, tag, cbId]
            let cb = s(a, 3)
            let tag = s(a, 2)
            HQNotify.shared.post(id: tag.isEmpty ? "hq-default" : tag, title: s(a, 0), body: s(a, 1))
            reply(cb, ["ok": true])

        case "officialCar":
            // 返回官方车图探测结果：img(dataURL) / keys(字段名) / diag / url
            let cb = s(a, 0)
            var o: [String: Any] = [
                "ok": true,
                "img": store.string("officialCarImgData"),
                "keys": store.string("vehInfoKeys"),
                "diag": store.string("vehDiag"),
                "diag2": store.string("vehDiag2"),
                "capTypes": store.string("capTypes"),
                "url": store.string("officialCarImgUrl")
            ]
            reply(cb, o)

        case "nearby":
            // 紧急呼救附近地点：args = [category, lat, lng, cbId]
            let cb = s(a, 3)
            let cat = s(a, 0)
            let lat = Double(s(a, 1))
            let lng = Double(s(a, 2))
            if lat == nil || lng == nil {
                reply(cb, ["ok": false, "list": [Any]()])
                return
            }
            HQNearby.search(category: cat, lat: lat!, lng: lng!) { [weak self] list in
                self?.reply(cb, ["ok": true, "list": list])
            }

        default:
            break
        }
    }

    // MARK: - 个人资料

    private func handleCloudProfile(_ r: HQResult, _ cb: String) {
        if !r.ok {
            reply(cb, ["ok": false, "msg": r.error.isEmpty ? "获取云端资料失败" : r.error])
            return
        }
        guard let o = HQJson.object(r.body), let d = o["data"] as? [String: Any] else {
            reply(cb, ["ok": false, "msg": "云端资料为空"])
            return
        }
        let nick = HQJson.str(d["nickname"])
        let bio = HQJson.str(d["userSignature"])
        let imgUrl = HQJson.str(d["userImg"])
        let phone = store.string("phone")
        let oldUrl = store.string("cloudAvatarUrl")
        let cached = store.string("avatar")
        let samePhone = phone == store.string("avatarPhone")
        let cachedAvatar = (samePhone && imgUrl == oldUrl) ? cached : ""
        store.set("nickName", nick)
        store.set("localNick", nick)
        store.set("localBio", bio)
        store.set("cloudNick", nick)
        store.set("cloudBio", bio)
        store.set("cloudAvatarUrl", imgUrl)
        if imgUrl.isEmpty { store.removeKeys(["avatar", "avatarPhone"]) }
        if imgUrl.isEmpty || !cachedAvatar.isEmpty {
            reply(cb, ["ok": true, "nickName": nick, "bio": bio,
                       "avatar": imgUrl.isEmpty ? "" : cachedAvatar, "avatarUrl": imgUrl, "phone": phone])
            return
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let dataUrl = self.api.fetchAvatarDataUrl(imgUrl)
            if !dataUrl.isEmpty {
                self.store.set("avatar", dataUrl)
                self.store.set("avatarPhone", phone)
                self.store.set("cloudAvatarUrl", imgUrl)
            }
            DispatchQueue.main.async {
                self.reply(cb, ["ok": true, "nickName": nick, "bio": bio,
                                "avatar": dataUrl, "avatarUrl": imgUrl, "phone": phone])
            }
        }
    }

    private func handleSaveProfile(_ nick: String, _ bio: String, _ cb: String) {
        let n = nick.trimmingCharacters(in: .whitespacesAndNewlines)
        let b = bio.trimmingCharacters(in: .whitespacesAndNewlines)
        if n.isEmpty { reply(cb, ["ok": false, "msg": "请输入昵称"]); return }
        if n.count > 20 { reply(cb, ["ok": false, "msg": "昵称最多 20 个字"]); return }
        if b.count > 80 { reply(cb, ["ok": false, "msg": "简介最多 80 个字"]); return }
        let oldNick = store.string("cloudNick", or: store.string("nickName"))
        let nickToSend: String? = (n == oldNick) ? nil : n
        api.hqModifyProfile(nickname: nickToSend, signature: b, userImg: nil) { [weak self] r in
            guard let self = self else { return }
            if !r.ok {
                var msg = r.error.isEmpty ? "同步失败" : r.error
                if msg.contains("昵称已存在") && n == oldNick { msg = "保存失败，请稍后重试" }
                self.reply(cb, ["ok": false, "msg": "云端同步失败：" + msg])
                return
            }
            let ph = self.store.string("phone")
            self.store.set("localNick", n)
            self.store.set("localBio", b)
            self.store.set("nickName", n)
            self.store.set("avatarPhone", ph)
            self.store.set("cloudNick", n)
            self.store.set("cloudBio", b)
            self.reply(cb, ["ok": true, "nickName": n, "bio": b, "avatar": self.store.string("avatar")])
        }
    }

    /// 切换账号后清掉上一账号/车型的派生缓存（VIN 按账号隔离保存在 HQStore，不受影响）
    private func clearVehicleCaches() {
        store.removeKeys(["capTypes", "vehDiag", "vehDiag2", "vehInfoKeys",
                          "officialCarImgUrl", "officialCarImgData", "officialCarGlbUrl", "officialCarGlbLocal"])
    }

    private func handleLogin(phone: String, r: HQResult, cb: String) {
        if !r.ok {
            reply(cb, r.dict())
            return
        }
        guard let o = HQJson.object(r.body), let d = o["data"] as? [String: Any] else {
            reply(cb, ["ok": false, "msg": "登录失败，请稍后重试"])
            return
        }
        // 登录响应也做一次远控能力探测（部分车型的能力数据在登录返回里）
        let loginProbe = HQCapabilityProbe.scan(o)
        if loginProbe.types.count >= 2 {
            store.set("capTypes", loginProbe.types.joined(separator: ","))
        }
        let token = HQJson.str(d["token"])
        if token.isEmpty {
            reply(cb, ["ok": false, "msg": "登录失败，请稍后重试"])
            return
        }
        var nick = HQJson.str(d["nickName"])
        let aid = HQJson.str(d["aid"])
        let cid = HQJson.str(d["cid"])
        let sameProf = phone == store.string("avatarPhone")
        let bio = sameProf ? store.string("localBio") : ""
        if sameProf && !store.string("localNick").isEmpty { nick = store.string("localNick") }
        store.setToken(token)
        store.set("phone", phone)
        store.set("nickName", nick)
        store.set("aid", aid)
        store.set("kcId", cid)
        store.set("grayRefreshToken", HQJson.str(d["grayRefreshToken"]))
        if !sameProf {
            store.removeKeys(["avatar", "avatarPhone", "cloudNick", "cloudBio", "cloudAvatarUrl"])
        }
        clearVehicleCaches()
        reply(cb, ["ok": true, "nickName": nick, "bio": bio, "phone": phone, "aid": aid,
                   "vin": store.vin,
                   "avatar": sameProf ? store.string("avatar") : ""])
    }

    // MARK: - 手机号 / 同步码

    private func handleSetPhone(_ phone: String, _ cb: String) {
        let p = phone.filter { "0123456789".contains($0) }
        if p.count != 11 {
            reply(cb, "{\"ok\":false,\"msg\":\"请输入 11 位手机号\"}")
            return
        }
        store.set("phone", p)
        store.set("avatarPhone", p)
        reply(cb, "{\"ok\":true,\"phone\":\"\(p)\"}")
    }

    private func handleExportSession(_ cb: String) {
        if store.token.isEmpty {
            reply(cb, "")
            return
        }
        let o: [String: Any] = [
            "phone": store.string("phone"),
            "nickName": store.string("nickName"),
            "aid": store.string("aid"),
            "kcId": store.string("kcId"),
            "token": store.token,
            "grayRefreshToken": store.string("grayRefreshToken"),
            "vin": store.vin,
            "pin": store.pin,
            "avatar": store.string("avatar"),
            "bio": store.string("bio")
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: o, options: []) else {
            reply(cb, "")
            return
        }
        reply(cb, "HQ1." + data.base64EncodedString())
    }

    private func handleImportSession(_ code: String, _ tail: String) -> String {
        let invalid = "{\"ok\":false,\"msg\":\"同步码无效\"}"
        var c = code.trimmingCharacters(in: .whitespacesAndNewlines)
        if c.hasPrefix("HQ1.") { c = String(c.dropFirst(4)) }
        c = c.components(separatedBy: .whitespacesAndNewlines).joined()
        guard let raw = Data(base64Encoded: c),
              let text = String(data: raw, encoding: .utf8),
              let o = HQJson.object(text) else { return invalid }
        let token = HQJson.str(o["token"])
        if token.isEmpty { return invalid }
        let phone = HQJson.str(o["phone"]).filter { "0123456789".contains($0) }
        if phone.count != 11 { return "{\"ok\":false,\"msg\":\"同步码缺少账号手机号，无法验证尾号\"}" }
        let tailText = tail.filter { "0123456789".contains($0) }
        if tailText.count != 4 { return "{\"ok\":false,\"msg\":\"请输入同账号手机号后 4 位\"}" }
        if String(phone.suffix(4)) != tailText { return "{\"ok\":false,\"msg\":\"手机尾号不正确，请核对同步码所属账号\"}" }
        var nick = HQJson.str(o["nickName"])
        let aid = HQJson.str(o["aid"])
        let kcId = HQJson.str(o["kcId"])
        let samePhone = phone == store.string("phone") || phone == store.string("avatarPhone")
        let sameProf = phone == store.string("avatarPhone")
        let bio = sameProf ? store.string("localBio") : HQJson.str(o["bio"])
        if sameProf && !store.string("localNick").isEmpty { nick = store.string("localNick") }
        let vinIn = HQJson.str(o["vin"])
        var syncPin = HQJson.str(o["pin"]).filter { "0123456789".contains($0) }
        if syncPin.count > 6 { syncPin = String(syncPin.prefix(6)) }
        if syncPin.count != 6 { syncPin = samePhone ? store.pin : "" }
        store.setToken(token)
        store.set("phone", phone)
        store.set("nickName", nick)
        store.set("aid", aid)
        store.set("kcId", kcId)
        store.set("grayRefreshToken", HQJson.str(o["grayRefreshToken"]))
        if vinIn.count == 17 { store.set("vin", vinIn) } else if !samePhone { store.set("vin", "") }
        if !syncPin.isEmpty { store.setPin(syncPin) } else if !samePhone { store.setPin("") }
        if !sameProf {
            store.removeKeys(["avatar", "avatarPhone", "cloudNick", "cloudBio", "cloudAvatarUrl"])
        }
        clearVehicleCaches()
        let res: [String: Any] = [
            "ok": true, "nickName": nick, "bio": bio, "phone": phone, "aid": aid,
            "hqAid": kcId, "vin": store.vin, "pin": store.pin,
            "avatar": sameProf ? store.string("avatar") : ""
        ]
        return HQJson.stringify(res)
    }

    // MARK: - 头像

    private func finishPickAvatar(_ image: UIImage?) {
        guard let cb = avatarCbId else { return }
        avatarCbId = nil
        guard let img = image else {
            reply(cb, ["ok": false, "msg": "未选择图片"])
            return
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            guard let jpg = ImageTools.centerSquareJPEG(img, side: 192, quality: 0.86) else {
                DispatchQueue.main.async { self.reply(cb, ["ok": false, "msg": "无法读取图片"]) }
                return
            }
            let dataUrl = "data:image/jpeg;base64," + jpg.base64EncodedString()
            let phone = self.store.string("phone")
            self.api.hqUploadAvatar(jpg) { [weak self] up in
                guard let self = self else { return }
                if !up.ok {
                    let m = up.error.isEmpty ? "上传失败" : up.error
                    self.reply(cb, ["ok": false, "msg": "头像上传失败：" + m])
                    return
                }
                let remoteUrl = self.api.avatarUrlOf(up.body)
                if remoteUrl.isEmpty {
                    self.reply(cb, ["ok": false, "msg": "头像上传失败：云端未返回地址"])
                    return
                }
                self.api.hqModifyProfile(nickname: nil, signature: nil, userImg: remoteUrl) { [weak self] mod in
                    guard let self = self else { return }
                    if !mod.ok {
                        let m = mod.error.isEmpty ? "同步失败" : mod.error
                        self.reply(cb, ["ok": false, "msg": "头像同步失败：" + m])
                        return
                    }
                    self.store.set("avatar", dataUrl)
                    self.store.set("avatarPhone", phone)
                    self.store.set("cloudAvatarUrl", remoteUrl)
                    self.reply(cb, ["ok": true, "avatar": dataUrl, "avatarUrl": remoteUrl])
                }
            }
        }
    }

    // MARK: - 扫码

    private func startScan() {
        guard let cb = scanCbId, !cb.isEmpty else { return }
        guard let top = HQUI.topViewController() else {
            scanCbId = nil
            reply(cb, ["ok": false, "msg": "无法打开扫码页面"])
            return
        }
        let vc = QRScannerViewController()
        vc.modalPresentationStyle = .fullScreen
        vc.onFinish = { [weak self] outcome in
            guard let self = self, let c = self.scanCbId else { return }
            self.scanCbId = nil
            switch outcome {
            case .text(let t): self.reply(c, ["ok": true, "text": t])
            case .cancelled: self.reply(c, ["ok": false, "msg": "已取消扫码"])
            case .denied: self.reply(c, ["ok": false, "msg": "未获得相机权限"])
            }
        }
        top.present(vc, animated: true)
    }

    private func startPickQrImage() {
        guard let cb = qrPickCbId, !cb.isEmpty else { return }
        guard let top = HQUI.topViewController() else {
            qrPickCbId = nil
            reply(cb, ["ok": false, "msg": "无法打开相册"])
            return
        }
        ImagePicker.pick(from: top) { [weak self] image in
            guard let self = self else { return }
            let c = self.qrPickCbId
            self.qrPickCbId = nil
            guard let cb2 = c, !cb2.isEmpty else { return }
            guard let img = image else {
                self.reply(cb2, ["ok": false, "msg": "未选择图片"])
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let text = QRCodeImage.decodeQR(img)
                DispatchQueue.main.async {
                    if let t = text, !t.isEmpty {
                        self.reply(cb2, ["ok": true, "text": t])
                    } else {
                        self.reply(cb2, ["ok": false, "msg": "图片中没有识别到二维码"])
                    }
                }
            }
        }
    }

    // MARK: - 控车（下发 + 轮询结果）

    private func parsePoll(_ pr: HQResult) -> (String, String) {
        if pr.code != 200 || pr.body.isEmpty { return ("", "") }
        guard let po = HQJson.object(pr.body) else { return ("", "") }
        let res = (po["result"] as? [String: Any]) ?? po
        let st = HQJson.str(res["status"])
        if st.isEmpty { return ("", "") }
        var em = HQJson.str(res["errMessage"])
        if em.isEmpty { em = HQJson.str(res["errorMessage"]) }
        if em.isEmpty { em = HQJson.str(res["statusMessage"]) }
        if em.isEmpty { em = HQJson.str(res["message"]) }
        var ec = HQJson.str(res["errCode"])
        if ec.isEmpty { ec = HQJson.str(res["errorCode"]) }
        if ec.isEmpty { ec = HQJson.str(res["statusCode"]) }
        if !ec.isEmpty && ec != "0" && ec != "000000" { em = ec + (em.isEmpty ? "" : " " + em) }
        return (st, em)
    }

    private func handleControl(op: String, opType: String, ext: String, cb: String, air: Bool = false, official: Bool = false, widget: Bool = false, fast: Bool = false) {
        let extJson = ext.isEmpty ? "{}" : ext
        let finish: (HQResult) -> Void = { [weak self] r in
            guard let self = self else { return }
            if !r.ok {
                self.reply(cb, r.dict())
                return
            }
            var opId = ""
            if let o = HQJson.object(r.body) { opId = HQJson.str(o["operationId"]) }
            if opId.isEmpty {
                self.reply(cb, ["ok": true, "state": "SUCCEED", "msg": "指令已下发"])
                return
            }
            let operationId = opId
            if fast {
                // 快速确认：服务端已受理立即返回，JS 先行反馈；最终结果由后台轮询回传 window.__controlResult
                self.reply(cb, ["ok": true, "state": "PENDING", "msg": "指令已下发", "opId": operationId])
            }
            self.pollControl(operationId: operationId, air: air, fast: fast, cb: cb)
        }
        if air {
            api.airControl(op, opType, extJson, completion: finish)
        } else if official {
            api.controlOfficial(op, opType, extJson, completion: finish)
        } else if widget {
            api.controlWidget(op, opType, extJson, completion: finish)
        } else {
            api.control(op, opType, extJson, completion: finish)
        }
    }

    /// 轮询控车执行结果：首个轮询立即发出，按已耗时自适应间隔（前 5 秒约 0.3s/次，5~15 秒 0.6s/次，之后 1s/次）。
    private func pollControl(operationId: String, air: Bool, fast: Bool, cb: String) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let start = Date()
            let deadline = start.timeIntervalSince1970 + 45
            while Date().timeIntervalSince1970 < deadline {
                guard let strong = self else { return }
                let t0 = Date()
                var out: (String, String) = ("", "")
                if air {
                    out = strong.parsePoll(strong.api.pollAirSync(operationId))
                    if out.0.isEmpty { out = strong.parsePoll(strong.api.pollSync(operationId)) }
                } else {
                    out = strong.parsePoll(strong.api.pollSync(operationId))
                }
                let st = out.0, em = out.1
                if st == "SUCCEED" {
                    strong.deliverControl(fast: fast, cb: cb, payload: ["ok": true, "state": "SUCCEED", "msg": "执行成功"])
                    return
                }
                if st == "FAILED" {
                    let msg = em.isEmpty ? "车辆执行失败" : em
                    strong.deliverControl(fast: fast, cb: cb, payload: ["ok": false, "state": "FAILED", "msg": msg])
                    return
                }
                let elapsed = Date().timeIntervalSince(start)
                let target: TimeInterval = elapsed < 5 ? 0.3 : (elapsed < 15 ? 0.6 : 1.0)
                let took = Date().timeIntervalSince(t0)
                Thread.sleep(forTimeInterval: max(0.05, target - took))
            }
            self?.deliverControl(fast: fast, cb: cb, payload: ["ok": true, "state": "IN_PROGRESS",
                                                                 "msg": "指令已下发，车辆长时间无响应（可能已离线）"])
        }
    }

    private func deliverControl(fast: Bool, cb: String, payload: [String: Any]) {
        if fast {
            let idLit = HQJson.literal(cb)
            let lit = HQJson.literal(payload)
            eval("window.__controlResult&&window.__controlResult(\(idLit),\(lit))")
        } else {
            reply(cb, payload)
        }
    }
}
