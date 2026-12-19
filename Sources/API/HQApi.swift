import Foundation
import UIKit

/// 对应 Android Api.java：所有官方接口（直连红旗网关 + hqapp 业务 + 高德逆地理 + 头像下载）。
/// 所有公开方法同步跑在后台队列，completion 统一回主线程。
final class HQApi {
    static let shared = HQApi()

    private let client = HQClient.shared
    private let store = HQStore.shared
    private let bg = DispatchQueue(label: "hq.api", attributes: .concurrent)

    private let clockLock = NSLock()
    private var clockSynced = false
    private var serverOffsetMs: Int64 = 0

    // MARK: - 时钟校准

    func calibrateClock() {
        bg.async { _ = self.ensureClock() }
    }

    @discardableResult
    private func ensureClock() -> Bool {
        clockLock.lock()
        defer { clockLock.unlock() }
        if clockSynced { return true }
        return calibrateLocked()
    }

    @discardableResult
    private func forceCalibrateClock() -> Bool {
        clockLock.lock()
        defer { clockLock.unlock() }
        return calibrateLocked()
    }

    private func calibrateLocked() -> Bool {
        guard let url = URL(string: HQConfig.host + "/") else { return false }
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        let raw = client.sendSync(req, timeout: 15)
        guard let resp = raw.response else { return false }
        var dateText = resp.value(forHTTPHeaderField: "Date")
        if dateText == nil {
            for (k, v) in resp.allHeaderFields {
                if String(describing: k).lowercased() == "date", let s = v as? String { dateText = s; break }
            }
        }
        guard let d = dateText, !d.isEmpty else { return false }
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.timeZone = TimeZone(identifier: "GMT")
        fmt.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
        guard let date = fmt.date(from: d) else { return false }
        let offset = Int64((date.timeIntervalSince1970 * 1000).rounded()) - Int64((Date().timeIntervalSince1970 * 1000).rounded())
        serverOffsetMs = offset
        clockSynced = true
        return true
    }

    private var signt: Int64 {
        Int64((Date().timeIntervalSince1970 * 1000).rounded()) + serverOffsetMs
    }

    // MARK: - 请求构造

    static func urlEncode(_ s: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-_.*")
        return s.addingPercentEncoding(withAllowedCharacters: allowed) ?? s
    }

    // MARK: - VIN 自动解析（多账号隔离：每个账号只用自己的车）

    private let vinLock = NSLock()

    /// 从网关返回体中按字段特征提取 17 位 VIN（对齐 HQLINK_WEB extractVinFromBody）
    private func extractVinFromBody(_ body: String) -> String {
        guard let root = HQJson.object(body) else { return "" }
        var found = ""
        func add(_ v: Any?) {
            if found.count == 17 { return }
            let s = HQJson.str(v).trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
            if HQStore.isValidVin(s) { found = s }
        }
        func walk(_ v: Any, _ depth: Int) {
            if found.count == 17 || depth > 5 { return }
            if let arr = v as? [Any] {
                for it in arr.prefix(5) { walk(it, depth + 1); if found.count == 17 { return } }
                return
            }
            guard let d = v as? [String: Any] else { return }
            for k in ["vin", "vinCode", "defaultVin", "defaultVIN", "selectedVin"] { add(d[k]); if found.count == 17 { return } }
            add(d["data"]); add(d["result"])
            if found.count == 17 { return }
            for k in ["vehicleInfoVO", "vehicleInfo", "data", "result"] {
                if let sub = d[k] { walk(sub, depth + 1); if found.count == 17 { return } }
            }
        }
        walk(root, 0)
        return found
    }

    /// 取当前账号的 VIN；未解析/格式不对时用登录令牌向官方查询默认车辆 VIN 并写入该账号名下。
    @discardableResult
    private func ensureVin() -> String {
        let cur = store.vin
        if HQStore.isValidVin(cur) { return cur }
        vinLock.lock()
        defer { vinLock.unlock() }
        let again = store.vin
        if HQStore.isValidVin(again) { return again }
        let aid = store.aid, token = store.token
        if aid.isEmpty || token.isEmpty { return again }
        _ = ensureClock()
        let url = HQConfig.host + "/fusionLayer/ownership/queryDefaultVinByUserId?aid=" + HQApi.urlEncode(aid) + "&token=" + HQApi.urlEncode(token)
        let r = execute(makeRequest(url, auth: true, contentType: "application/json"))
        if r.ok {
            let v = extractVinFromBody(r.body)
            if HQStore.isValidVin(v) {
                store.setVin(v)
                return v
            }
        }
        return again
    }

    private func baseHeaders() -> [String: String] {
        let st = signt
        let nc = HQCrypto.nonce()
        return [
            "signt": String(st),
            "devModel": "HBP-AL00",
            "simAudit": "SUCCEED",
            "os": "android",
            "appVer": HQConfig.appVer,
            "appkey": HQConfig.appKey,
            "nonce": nc,
            "atsCode": HQCrypto.atsCode(signt: st, nonce: nc),
            "appVerCode": HQConfig.appVerCode,
            "manufacturer": "HUAWEI",
            "User-Agent": HQConfig.userAgent
        ]
    }

    private func makeRequest(_ urlString: String, method: String = "GET", body: Data? = nil,
                             auth: Bool = true, contentType: String? = nil) -> URLRequest? {
        guard let url = URL(string: urlString) else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = method
        var headers = baseHeaders()
        if auth {
            let tk = store.token
            headers["token"] = tk
            headers["Authorization"] = "Bearer " + tk
            headers["vin"] = store.vin
        }
        if let ct = contentType { headers["Content-Type"] = ct }
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        req.httpBody = body
        return req
    }

    private func jsonBody(_ obj: [String: Any]) -> Data? {
        try? JSONSerialization.data(withJSONObject: obj, options: [])
    }

    private func postJSON(_ url: String, _ obj: [String: Any], auth: Bool = true) -> HQResult {
        execute(makeRequest(url, method: "POST", body: jsonBody(obj), auth: auth, contentType: "application/json"))
    }

    private func execute(_ req: URLRequest?) -> HQResult {
        guard let req = req else {
            var r = HQResult(); r.error = "无效请求地址"; return r
        }
        let raw = client.sendSync(req, timeout: 30)
        var r = HQResult()
        if let e = raw.error {
            let ns = e as NSError
            r.error = "\(e.localizedDescription) [\(ns.domain) \(ns.code) | \(client.tlsNote)]"
            return r
        }
        r.code = raw.response?.statusCode ?? 0
        r.body = raw.data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        r.ok = r.code == 200 && (r.body.contains("\"SUCCEED\"") || r.body.contains("\"statusCode\":\"0\""))
        r.sessionExpired = r.body.contains("user.0032") || r.body.contains("登录信息已过期")
        return r
    }

    private func parseHq(_ req: URLRequest?) -> HQResult {
        guard let req = req else {
            var r = HQResult(); r.error = "无效请求地址"; return r
        }
        let raw = client.sendSync(req, timeout: 30)
        var r = HQResult()
        if let e = raw.error {
            let ns = e as NSError
            r.error = "\(e.localizedDescription) [\(ns.domain) \(ns.code) | \(client.tlsNote)]"
            return r
        }
        r.code = raw.response?.statusCode ?? 0
        r.body = raw.data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        r.ok = false
        if r.code == 200 && !r.body.isEmpty {
            if let o = HQJson.object(r.body) {
                let code = HQJson.str(o["code"]).isEmpty ? HQJson.str(o["statusCode"]) : HQJson.str(o["code"])
                r.ok = (code == "000000" || code == "0")
                if !r.ok {
                    let m = HQJson.str(o["msg"]).isEmpty ? HQJson.str(o["statusMessage"]) : HQJson.str(o["msg"])
                    r.error = m.isEmpty ? "云端返回异常" : m
                }
            }
        } else if r.code != 200 {
            r.error = "HTTP \(r.code)"
        }
        return r
    }

    private func run(_ work: @escaping () -> HQResult, _ completion: @escaping (HQResult) -> Void) {
        bg.async {
            let r = work()
            DispatchQueue.main.async { completion(r) }
        }
    }

    /// 只读接口（车况/定位/车型）的瞬时网络失败自动重试一次（不重试登录过期与业务错误）。
    private func isTransient(_ r: HQResult) -> Bool {
        if r.sessionExpired { return false }
        if !r.error.isEmpty { return true }
        if r.code == 0 || r.code >= 500 { return true }
        if r.code == 200 && r.body.isEmpty { return true }
        return false
    }

    private func runRetry(_ work: @escaping () -> HQResult, _ completion: @escaping (HQResult) -> Void) {
        bg.async {
            let first = work()
            var out = first
            if self.isTransient(first) {
                Thread.sleep(forTimeInterval: 0.5)
                out = work()
            }
            DispatchQueue.main.async { completion(out) }
        }
    }

    // MARK: - 登录

    func sendCode(_ phone: String, completion: @escaping (HQResult) -> Void) {
        bg.async {
            _ = self.ensureClock()
            var r = self.doSendCode(phone)
            if !r.ok && r.body.contains("非法请求拦截") {
                _ = self.forceCalibrateClock()
                r = self.doSendCode(phone)
            }
            DispatchQueue.main.async { completion(r) }
        }
    }

    private func doSendCode(_ phone: String) -> HQResult {
        let enc = HQApi.urlEncode(HQCrypto.aesEncryptBase64(phone))
        let url = HQConfig.host + "/faw-gaia/user/verifyCode/getVerifyCode?useFlag=carOwner_app_verifyLogin&mobile=" + enc
        return execute(makeRequest(url, auth: false, contentType: "*/*"))
    }

    func login(_ phone: String, _ code: String, completion: @escaping (HQResult) -> Void) {
        bg.async {
            _ = self.ensureClock()
            var r = self.doLogin(phone, code)
            if !r.ok && r.body.contains("非法请求拦截") {
                _ = self.forceCalibrateClock()
                r = self.doLogin(phone, code)
            }
            DispatchQueue.main.async { completion(r) }
        }
    }

    private func doLogin(_ phone: String, _ code: String) -> HQResult {
        let body: [String: Any] = [
            "inviteCode": "",
            "mobile": HQCrypto.aesEncryptBase64(phone),
            "deviceId": store.deviceId + "tsp2",
            "verificationCode": HQCrypto.aesEncryptBase64(code)
        ]
        return execute(makeRequest(HQConfig.host + "/faw-gaia/user/account/vc/login",
                                   method: "POST", body: jsonBody(body), auth: false, contentType: "application/json"))
    }

    // MARK: - 车况 / 位置 / 驾驶 / 控车

    func snapshot(completion: @escaping (HQResult) -> Void) {
        runRetry({ let vin = self.ensureVin(); return self.postJSON(HQConfig.host + "/vehicle-status/public/condition/getSnapshotV2", ["vin": vin]) }, completion)
    }

    func location(completion: @escaping (HQResult) -> Void) {
        runRetry({ let vin = self.ensureVin(); return self.execute(self.makeRequest(HQConfig.host + "/location/public/location/getLastLocation?uniqueId=" + vin)) }, completion)
    }

    func vhlInfo(completion: @escaping (HQResult) -> Void) {
        run({ let vin = self.ensureVin(); return self.execute(self.makeRequest(HQConfig.host + "/vehicle-customer/vehCusRelation/getVhlInfo?vin=" + vin)) }, completion)
    }

    func vehicleInfo(completion: @escaping (HQResult) -> Void) {
        let url = HQConfig.host + "/fusionLayer/ownership/queryDefaultVinByUserId?aid=" + store.aid + "&token=" + store.token
        runRetry({
            let r = self.execute(self.makeRequest(url, auth: true, contentType: "application/json"))
            // 自动学习本账号默认车辆的 VIN（后续 snapshot/location/control 等接口都依赖它）
            if r.ok, let o = HQJson.object(r.body),
               let data = o["data"] as? [String: Any],
               let list = data["vehicleInfoVO"] as? [[String: Any]],
               let first = list.first,
               let vi = first["vehicleInfo"] as? [String: Any] {
                let vin = HQJson.str(vi["vin"]).trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
                if HQStore.isValidVin(vin) {
                    self.store.setVin(vin)
                } else {
                    let fallback = self.extractVinFromBody(r.body)
                    if HQStore.isValidVin(fallback) { self.store.setVin(fallback) }
                }
                // 从官方车辆详情响应里自动探测本车支持的远控功能（以服务端数据为准）
                let probe = HQCapabilityProbe.scan(o)
                if !probe.diag.isEmpty { self.store.set("vehDiag2", probe.diag) }
                if probe.types.count >= 2 {
                    self.store.set("capTypes", probe.types.joined(separator: ","))
                }
                // 探测官方车图 URL（字段名未知，按值特征扫描）
                let found = HQOfficialCar.scan(vi: vi, full: first)
                if !found.keys.isEmpty { self.store.set("vehInfoKeys", found.keys) }
                if !found.candidates.isEmpty { self.store.set("vehDiag", found.candidates) }
                if !found.img.isEmpty && self.store.string("officialCarImgUrl") != found.img {
                    self.store.set("officialCarImgUrl", found.img)
                    self.store.set("officialCarImgData", "")
                    self.downloadCarImage(found.img)
                }
            }
            return r
        }, completion)
    }

    /// 通用图片下载（停车照片等）：使用 imageSession（放宽私有证书校验），压缩到最长边 1600px 的 JPEG 后返回 dataURL
    func fetchImageDataUrl(_ urlString: String, completion: @escaping ([String: Any]) -> Void) {
        bg.async {
            var s = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
            if s.hasPrefix("//") { s = "https:" + s }
            if !s.lowercased().hasPrefix("http://") && !s.lowercased().hasPrefix("https://") && s.hasPrefix("/") {
                s = HQConfig.host + s
            }
            guard let url = URL(string: s), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
                DispatchQueue.main.async { completion(["ok": false, "msg": "图片地址无效"]) }
                return
            }
            var req = URLRequest(url: url)
            req.setValue(HQConfig.userAgent, forHTTPHeaderField: "User-Agent")
            let raw = self.client.sendSync(req, session: self.client.imageSession, timeout: 20)
            guard raw.error == nil, let data = raw.data, !data.isEmpty else {
                DispatchQueue.main.async { completion(["ok": false, "msg": "图片下载失败"]) }
                return
            }
            if data.count > 15 * 1024 * 1024 {
                DispatchQueue.main.async { completion(["ok": false, "msg": "图片过大"]) }
                return
            }
            guard let img = UIImage(data: data) else {
                DispatchQueue.main.async { completion(["ok": false, "msg": "图片格式不支持"]) }
                return
            }
            let scaled = ImageTools.scaledDown(img, maxSide: 1600)
            guard let out = scaled.jpegData(compressionQuality: 0.86), !out.isEmpty else {
                DispatchQueue.main.async { completion(["ok": false, "msg": "图片处理失败"]) }
                return
            }
            let dataUrl = "data:image/jpeg;base64," + out.base64EncodedString()
            DispatchQueue.main.async { completion(["ok": true, "dataUrl": dataUrl]) }
        }
    }

    /// 下载官方车图为 dataURL（图片域名可能用 FAW 私有证书 → imageSession trust-all）
    private func downloadCarImage(_ urlString: String) {
        bg.async {
            guard let url = URL(string: urlString) else { return }
            var req = URLRequest(url: url)
            req.setValue(HQConfig.userAgent, forHTTPHeaderField: "User-Agent")
            let raw = self.client.sendSync(req, session: self.client.imageSession, timeout: 20)
            guard raw.error == nil, let data = raw.data, !data.isEmpty, data.count <= 12 * 1024 * 1024 else { return }
            guard let img = UIImage(data: data) else { return }
            let isPNG = data.count > 4 && data[0] == 0x89 && data[1] == 0x50
            let scaled = isPNG ? ImageTools.scaledDownAlpha(img, maxSide: 1200) : ImageTools.scaledDown(img, maxSide: 1200)
            let out: Data? = isPNG ? scaled.pngData() : scaled.jpegData(compressionQuality: 0.86)
            guard let outData = out, !outData.isEmpty else { return }
            let dataUrl = (isPNG ? "data:image/png;base64," : "data:image/jpeg;base64,") + outData.base64EncodedString()
            self.store.set("officialCarImgData", dataUrl)
        }
    }

    func driveSta(completion: @escaping (HQResult) -> Void) {
        run({ let vin = self.ensureVin(); return self.postJSON(HQConfig.host + "/drive-behavior/public/drive/getAppDriveSta", ["vin": vin]) }, completion)
    }

    func driveHistory(completion: @escaping (HQResult) -> Void) {
        run({ let vin = self.ensureVin(); return self.postJSON(HQConfig.host + "/drive-behavior/public/ev-drive/getHistoryDriveInfos", ["vin": vin]) }, completion)
    }

    func driveSummary(_ period: String, completion: @escaping (HQResult) -> Void) {
        let path: String
        if period == "week" { path = "/drive-behavior/public/ev-drive/getWeekDriveInfos" }
        else if period == "month" { path = "/drive-behavior/public/ev-drive/getMonthDriveInfos" }
        else { path = "/drive-behavior/public/ev-drive/getYearDriveInfos" }
        run({ let vin = self.ensureVin(); return self.postJSON(HQConfig.host + path, ["vin": vin]) }, completion)
    }

    func driveList(_ pageIndex: Int, _ pageSize: Int, completion: @escaping (HQResult) -> Void) {
        let pi = pageIndex < 1 ? 1 : pageIndex
        let ps = pageSize < 1 ? 10 : min(pageSize, 50)
        run({
            let vin = self.ensureVin()
            return self.postJSON(HQConfig.host + "/drive-behavior/public/ev-drive/getDriveInfoList",
                                 ["vin": vin, "pageIndex": pi, "pageSize": ps])
        }, completion)
    }

    func parkingPhoto(_ opId: String = "", completion: @escaping (HQResult) -> Void) {
        let oid = opId.trimmingCharacters(in: .whitespacesAndNewlines)
        runRetry({ let vin = self.ensureVin(); return self.postJSON(HQConfig.host + "/parkingphoto/queryParkingPhoto", ["opId": oid, "vin": vin]) }, completion)
    }

    func control(_ op: String, _ opType: String, _ extJson: String, completion: @escaping (HQResult) -> Void) {
        run({
            var o: [String: Any] = ["vin": self.ensureVin(), "op": op]
            if !opType.isEmpty { o["opType"] = opType }
            o["pin"] = HQCrypto.encPin(self.store.pin)
            o["source"] = "APP"
            o["deviceId"] = self.store.deviceId
            var ext: [String: Any] = [:]
            if let e = HQJson.object(extJson) { ext = e }
            o["extendAttribute"] = ext
            o["version"] = 1
            o["needVehStateOnResp"] = true
            if ["AC_CONTROL", "AC_TEMPERATURE", "RAPID_HEATING", "RAPID_COOLING", "AIR_PURIFICATION", "NATURAL_VENTILATION"].contains(opType) {
                o["multiOperationFlag"] = "true"
            }
            return self.execute(self.makeRequest(HQConfig.host + "/ca-vehicle-control/public/control/control?source=user",
                                                 method: "POST", body: self.jsonBody(o), auth: true, contentType: "application/json"))
        }, completion)
    }

    /// 空调/座椅等空气类控车：官方 App 走 `/ca-ac-control/public/control/control`（ControlServiceAirRequest）。
    /// extendAttribute 使用数字键：20=电源("1"/"0")、22=温度(["1","24"])、23=风量(["1","3"])、
    /// 24=模式、25=自然通风、29=另一路温度。失败后由前端回退到常规 ca-vehicle-control 路径重试。
    func airControl(_ op: String, _ opType: String, _ extJson: String, completion: @escaping (HQResult) -> Void) {
        run({
            var ext: [String: Any] = [:]
            if let e = HQJson.object(extJson) { ext = e }
            var rawDevice = self.store.deviceId
            if rawDevice.hasSuffix("tsp2") { rawDevice = String(rawDevice.dropLast(4)) }
            let multiOps: Set<String> = ["AC_CONTROL", "AC_TEMPERATURE", "RAPID_HEATING", "RAPID_COOLING", "AIR_PURIFICATION", "NATURAL_VENTILATION"]
            let body: [String: Any] = [
                "version": 1,
                "deviceId": rawDevice,
                "vin": self.ensureVin(),
                "pin": HQCrypto.encPin(self.store.pin),
                "source": "user",
                "opType": opType,
                "op": op,
                "extendAttribute": ext,
                "isNeedVehStateOnResp": true,
                "appId": String(Int.random(in: 10000000...99999999)),
                "multiOperationFlag": multiOps.contains(opType) ? "true" : "false"
            ]
            return self.execute(self.makeRequest(HQConfig.host + "/ca-ac-control/public/control/control",
                                                 method: "POST", body: self.jsonBody(body), auth: true, contentType: "application/json"))
        }, completion)
    }

    /// 官方 HS5 小组件模板请求：仅 deviceId / multiOperationFlag / op / opType / pin / source / vin / extendAttribute
    func controlWidget(_ op: String, _ opType: String, _ extJson: String, completion: @escaping (HQResult) -> Void) {
        run({
            var ext: [String: Any] = [:]
            if let e = HQJson.object(extJson) { ext = e }
            let o: [String: Any] = [
                "deviceId": self.store.deviceId,
                "multiOperationFlag": "true",
                "op": op,
                "opType": opType,
                "pin": HQCrypto.encPin(self.store.pin),
                "source": "user",
                "vin": self.ensureVin(),
                "extendAttribute": ext
            ]
            return self.execute(self.makeRequest(HQConfig.host + "/ca-vehicle-control/public/control/control?source=user",
                                                 method: "POST", body: self.jsonBody(o), auth: true, contentType: "application/json"))
        }, completion)
    }

    /// 官方 App 格式的常规控车请求（source=user、isNeedVehStateOnResp、appId、multiOperationFlag）
    func controlOfficial(_ op: String, _ opType: String, _ extJson: String, completion: @escaping (HQResult) -> Void) {
        run({
            var ext: [String: Any] = [:]
            if let e = HQJson.object(extJson) { ext = e }
            var rawDevice = self.store.deviceId
            if rawDevice.hasSuffix("tsp2") { rawDevice = String(rawDevice.dropLast(4)) }
            var o: [String: Any] = [
                "version": 1,
                "deviceId": rawDevice,
                "vin": self.ensureVin(),
                "pin": HQCrypto.encPin(self.store.pin),
                "source": "user",
                "opType": opType,
                "op": op,
                "extendAttribute": ext,
                "isNeedVehStateOnResp": true,
                "appId": String(Int.random(in: 10000000...99999999))
            ]
            if ["AC_CONTROL", "AC_TEMPERATURE", "RAPID_HEATING", "RAPID_COOLING", "AIR_PURIFICATION", "NATURAL_VENTILATION"].contains(opType) {
                o["multiOperationFlag"] = "true"
            }
            return self.execute(self.makeRequest(HQConfig.host + "/ca-vehicle-control/public/control/control?source=user",
                                                 method: "POST", body: self.jsonBody(o), auth: true, contentType: "application/json"))
        }, completion)
    }

    /// 同步轮询（在后台线程调用）：查询控车指令执行结果。
    func pollSync(_ operationId: String) -> HQResult {
        let url = HQConfig.host + "/ca-vehicle-control/public/control/polling?appId=&operationid=" + operationId
        return execute(makeRequest(url, method: "POST", body: Data(), auth: true, contentType: "application/json"))
    }

    /// 空调类控车轮询（官方 ca-ac-control/public/control/polling）
    func pollAirSync(_ operationId: String) -> HQResult {
        let url = HQConfig.host + "/ca-ac-control/public/control/polling"
        let vin = store.vin.isEmpty ? ensureVin() : store.vin
        return execute(makeRequest(url, method: "POST", body: jsonBody(["operationId": operationId, "vin": vin]), auth: true, contentType: "application/json"))
    }

    // MARK: - 官方控车安全码（6 位 PIN）修改 / 重置

    /// 发送重置安全码短信验证码（官方 useFlag=carOwner_app_resetPinCode，对应 HQLINK_WEB /api/hq/pin/sendCode）
    func sendPinCode(completion: @escaping (HQResult) -> Void) {
        bg.async {
            _ = self.ensureClock()
            var r = self.doSendPinCode()
            if !r.ok && r.body.contains("非法请求拦截") {
                _ = self.forceCalibrateClock()
                r = self.doSendPinCode()
            }
            DispatchQueue.main.async { completion(r) }
        }
    }

    private func doSendPinCode() -> HQResult {
        let phone = self.store.string("phone")
        guard phone.count == 11 else {
            var r = HQResult(); r.error = "当前登录账号缺少绑定手机号，请重新登录后再试"; return r
        }
        let url = HQConfig.host + "/user/verifyCode/getVerifyCode?ruleFlag=defaultRule&useFlag=carOwner_app_resetPinCode&mobile=" + HQApi.urlEncode(phone)
        return execute(makeRequest(url, contentType: "*/*"))
    }

    /// 官方「红旗智联」resetPinCode：短信验证码 + 新安全码，均 AES 加密后以表单提交
    func resetOfficialPin(_ code: String, _ pin: String, completion: @escaping (HQResult) -> Void) {
        bg.async {
            _ = self.ensureClock()
            var r = self.doResetPin(code, pin)
            if !r.ok && r.body.contains("非法请求拦截") {
                _ = self.forceCalibrateClock()
                r = self.doResetPin(code, pin)
            }
            DispatchQueue.main.async { completion(r) }
        }
    }

    private func doResetPin(_ code: String, _ pin: String) -> HQResult {
        let c = code.filter { "0123456789".contains($0) }
        let p = pin.filter { "0123456789".contains($0) }
        if c.count < 4 || c.count > 8 {
            var r = HQResult(); r.error = "请输入正确的短信验证码"; return r
        }
        if p.count != 6 {
            var r = HQResult(); r.error = "请输入 6 位数字新安全码"; return r
        }
        let form = [
            "verifyCode=" + HQApi.urlEncode(HQCrypto.encPin(c)),
            "ruleFlag=defaultRule",
            "useFlag=carOwner_app_resetPinCode",
            "pinCode=" + HQApi.urlEncode(HQCrypto.encPin(p)),
            "vin=" + HQApi.urlEncode(self.ensureVin()),
            "dealType=encrypt",
            "version=1"
        ].joined(separator: "&")
        return execute(makeRequest(HQConfig.host + "/vehicle-customer/vehicleAccRel/resetPinCode",
                                   method: "POST", body: form.data(using: .utf8), auth: true,
                                   contentType: "application/x-www-form-urlencoded"))
    }

    // MARK: - 逆地理（高德网页服务，无需登录态）

    func reverseGeocode(_ lat: String, _ lng: String, completion: @escaping (HQResult) -> Void) {
        bg.async {
            var r = HQResult()
            let urlStr = "https://www.amap.com/service/regeo?longitude=" + HQApi.urlEncode(lng) + "&latitude=" + HQApi.urlEncode(lat)
            if let url = URL(string: urlStr) {
                var req = URLRequest(url: url)
                req.setValue("Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36", forHTTPHeaderField: "User-Agent")
                req.setValue("https://www.amap.com/", forHTTPHeaderField: "Referer")
                let raw = self.client.sendSync(req, session: self.client.geoSession, timeout: 12)
                if let e = raw.error {
                    r.error = e.localizedDescription
                } else {
                    r.code = raw.response?.statusCode ?? 0
                    r.body = raw.data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                    r.ok = r.code == 200 && r.body.contains("\"status\":\"1\"")
                }
            } else {
                r.error = "无效请求地址"
            }
            DispatchQueue.main.async { completion(r) }
        }
    }

    // MARK: - hqapp（fawcshop）业务接口

    private func hqHeaders(_ req: inout URLRequest) {
        var dev = store.deviceId
        if dev.count < 12 { dev = "d936a85e6d3dd799" }
        let headers: [String: String] = [
            "Authorization": store.token,
            "aid": store.kcId,
            "platform": "2",
            "o35xzbbp": "qjzsuioa",
            "version": HQConfig.appVer,
            "X-Feature": "sprint3-demo",
            "anonymousId": dev,
            "tenantId": "03001001",
            "Content-Type": "application/json",
            "User-Agent": HQConfig.userAgent
        ]
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
    }

    private func hqRequestBuilder(_ urlString: String, method: String, body: Data?) -> URLRequest? {
        guard let url = URL(string: urlString) else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = method
        hqHeaders(&req)
        req.httpBody = body
        return req
    }

    func hqProfile(completion: @escaping (HQResult) -> Void) {
        run({
            let kid = self.store.kcId
            if kid.isEmpty { var r = HQResult(); r.error = "当前登录态缺少云端资料标识，请重新登录"; return r }
            let ts = Int64((Date().timeIntervalSince1970 * 1000).rounded())
            let url = HQConfig.hqApp + "/members/nova/visitor/queryHomePageInfo?interviewId=" + kid + "&refreshTime=" + String(ts)
            return self.parseHq(self.hqRequestBuilder(url, method: "GET", body: nil))
        }, completion)
    }

    func hqRequest(_ method: String, _ path: String, _ bodyText: String, completion: @escaping (HQResult) -> Void) {
        run({
            let kid = self.store.kcId
            if kid.isEmpty { var r = HQResult(); r.error = "当前登录态缺少云端资料标识，请重新登录"; return r }
            let p = path.trimmingCharacters(in: .whitespacesAndNewlines)
            if p.isEmpty { var r = HQResult(); r.error = "接口路径为空"; return r }
            let url: String
            if p.hasPrefix("http://") || p.hasPrefix("https://") { url = p }
            else { url = HQConfig.hqApp + (p.hasPrefix("/") ? p : "/" + p) }
            let m = method.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
            if m == "POST" {
                let t = bodyText.trimmingCharacters(in: .whitespacesAndNewlines)
                let txt = t.isEmpty ? "{}" : bodyText
                return self.parseHq(self.hqRequestBuilder(url, method: "POST", body: txt.data(using: .utf8)))
            }
            return self.parseHq(self.hqRequestBuilder(url, method: "GET", body: nil))
        }, completion)
    }

    func hqModifyProfile(nickname: String?, signature: String?, userImg: String?, completion: @escaping (HQResult) -> Void) {
        run({
            let kid = self.store.kcId
            if kid.isEmpty { var r = HQResult(); r.error = "当前登录态缺少云端资料标识，请重新登录"; return r }
            var o: [String: Any] = [:]
            if let n = nickname { o["nickname"] = n }
            if let s = signature { o["userSignature"] = s }
            if let u = userImg { o["userImg"] = u }
            if o.isEmpty {
                var r = HQResult(); r.ok = true; r.body = "{\"code\":\"000000\"}"; return r
            }
            let body = try? JSONSerialization.data(withJSONObject: o, options: [])
            return self.parseHq(self.hqRequestBuilder(HQConfig.hqApp + "/mall/v1/apiCus/jc_user_ext/modifyUserExt",
                                                      method: "POST", body: body))
        }, completion)
    }

    func hqUploadAvatar(_ jpeg: Data, completion: @escaping (HQResult) -> Void) {
        run({
            let kid = self.store.kcId
            if kid.isEmpty { var r = HQResult(); r.error = "当前登录态缺少云端资料标识，请重新登录"; return r }
            guard let url = URL(string: HQConfig.hqApp + "/contentcenter/base/v2/content/uploadPicUtils") else {
                var r = HQResult(); r.error = "无效请求地址"; return r
            }
            let boundary = "----HQLINK" + UUID().uuidString.replacingOccurrences(of: "-", with: "")
            var body = Data()
            func add(_ s: String) { if let d = s.data(using: .utf8) { body.append(d) } }
            add("--\(boundary)\r\n")
            add("Content-Disposition: form-data; name=\"imgFile\"; filename=\"avatar.jpg\"\r\n")
            add("Content-Type: image/jpeg\r\n\r\n")
            body.append(jpeg)
            add("\r\n--\(boundary)--\r\n")
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            self.hqHeaders(&req)
            req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            req.httpBody = body
            return self.parseHq(req)
        }, completion)
    }

    func avatarUrlOf(_ body: String) -> String {
        guard let o = HQJson.object(body),
              let data = o["data"] as? [String: Any],
              let arr = data["result"] as? [[String: Any]],
              let first = arr.first else { return "" }
        return HQJson.str(first["mediaFullPath"])
    }

    /// 下载头像并压成 192 的 dataURL（避免 WebView 不信任私有 CA 而头像裂图）。同步方法，请在后台线程调用。
    func fetchAvatarDataUrl(_ urlString: String) -> String {
        guard !urlString.isEmpty, let url = URL(string: urlString) else { return "" }
        var req = URLRequest(url: url)
        req.setValue(HQConfig.userAgent, forHTTPHeaderField: "User-Agent")
        let raw = client.sendSync(req, session: client.imageSession, timeout: 15)
        guard raw.error == nil, let data = raw.data, !data.isEmpty, data.count <= 8 * 1024 * 1024 else { return "" }
        guard let img = UIImage(data: data) else { return "" }
        guard let jpeg = ImageTools.centerSquareJPEG(img, side: 192, quality: 0.86) else { return "" }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
    }
}
