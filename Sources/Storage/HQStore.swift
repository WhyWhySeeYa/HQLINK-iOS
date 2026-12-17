import Foundation

/// 本机存储：键名与 Android SharedPreferences("hq") 完全一致（UserDefaults 承载）
final class HQStore {
    static let shared = HQStore()
    private let d = UserDefaults.standard

    private func raw(_ key: String) -> String { d.string(forKey: key) ?? "" }
    private func put(_ key: String, _ value: String) { d.set(value, forKey: key) }

    func string(_ key: String) -> String { raw(key) }
    func string(_ key: String, or fallback: String) -> String {
        d.object(forKey: key) == nil ? fallback : raw(key)
    }
    func set(_ key: String, _ value: String) { put(key, value) }
    func removeKeys(_ keys: [String]) { for k in keys { d.removeObject(forKey: k) } }

    var token: String { raw("token") }
    func setToken(_ v: String) { put("token", v) }
    var aid: String { raw("aid") }
    var vin: String { let v = raw("vin"); return v.isEmpty ? HQConfig.defaultVin : v }
    var kcId: String { raw("kcId") }
    var phone: String { raw("phone") }

    /// 控车「服务安全密码」（6 位，与官方「红旗智联」一致）。
    /// 注意：上游 Android 的默认值 "989608" 是作者本人的 PIN（与 DEFAULT_VIN 一样遗留），不能沿用；
    /// 未设置时返回空串，页面会引导用户输入自己的密码。
    var pin: String {
        guard let v = d.string(forKey: "pin") else { return "" }
        if v == "989608" { return "" }   // 旧版本（≤0.0.0.21）遗留的默认值，视为未设置
        return v
    }
    func setPin(_ v: String) { put("pin", v) }

    /// 设备标识：Android 用 ANDROID_ID；iOS 生成 UUID 并持久化
    var deviceId: String {
        if let v = d.string(forKey: "hqDeviceId"), !v.isEmpty { return v }
        let v = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        d.set(v, forKey: "hqDeviceId")
        return v
    }

    /// 退出登录（与 Android logout() 移除的键一致；phone/vin/pin/deviceId 保留）
    func clearLogin() {
        removeKeys(["token", "nickName", "aid", "grayRefreshToken", "kcId", "localNick", "localBio",
                    "cloudNick", "cloudBio", "cloudAvatarUrl", "avatar", "avatarPhone"])
    }

    /// boot() 返回值（JSON 文本，对应 Android MainActivity.Bridge.boot()）
    func bootPayload() -> String {
        let ph = raw("phone")
        let profOk = !ph.isEmpty && ph == raw("avatarPhone")
        var o: [String: Any] = [:]
        o["loggedIn"] = !token.isEmpty
        o["phone"] = ph
        if profOk && !raw("localNick").isEmpty {
            o["nickName"] = raw("localNick")
        } else {
            o["nickName"] = raw("nickName")
        }
        o["bio"] = profOk ? raw("localBio") : ""
        o["aid"] = raw("aid")
        o["hqAid"] = kcId
        o["vin"] = vin
        o["pin"] = pin
        o["version"] = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        if profOk { o["avatar"] = raw("avatar") }
        return HQJson.stringify(o)
    }
}
