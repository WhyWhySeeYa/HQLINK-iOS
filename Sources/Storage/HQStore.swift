import Foundation
import Security

/// 本机存储：普通键仍与 Android SharedPreferences("hq") 同名，存于 UserDefaults；
/// token 与 pin 为敏感凭据，优先存 Keychain（旧版 UserDefaults 明文会在首次读取时自动迁移）。
final class HQStore {
    static let shared = HQStore()
    private let d = UserDefaults.standard
    private let kcService = "com.hqlink.ios.secret"

    private func raw(_ key: String) -> String { d.string(forKey: key) ?? "" }
    private func put(_ key: String, _ value: String) { d.set(value, forKey: key) }

    // MARK: - Keychain

    private func kcQuery(_ account: String) -> [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: kcService,
            kSecAttrAccount as String: account
        ]
    }

    private func kcGet(_ account: String) -> String? {
        var q = kcQuery(account)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    @discardableResult
    private func kcSet(_ account: String, _ value: String) -> Bool {
        let data = Data(value.utf8)
        let attrs: [String: Any] = [kSecValueData as String: data]
        var st = SecItemUpdate(kcQuery(account) as CFDictionary, attrs as CFDictionary)
        if st == errSecItemNotFound {
            var add = kcQuery(account)
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            st = SecItemAdd(add as CFDictionary, nil)
        }
        return st == errSecSuccess
    }

    private func kcDel(_ account: String) {
        SecItemDelete(kcQuery(account) as CFDictionary)
    }

    /// 读取敏感键：Keychain 优先；没有时把旧版 UserDefaults 里的明文迁移进 Keychain。
    private func secret(_ account: String) -> String {
        if let v = kcGet(account), !v.isEmpty { return v }
        let legacy = d.string(forKey: account) ?? ""
        if !legacy.isEmpty {
            if account == "pin" && legacy == "989608" {   // 旧版本（≤0.0.0.21）遗留的默认值，视为未设置
                d.removeObject(forKey: account)
                return ""
            }
            if kcSet(account, legacy) { d.removeObject(forKey: account) }
            return legacy
        }
        return ""
    }

    /// 写入敏感键：Keychain 写入失败时退回 UserDefaults，避免个别签名环境下登录态丢失。
    private func setSecret(_ account: String, _ value: String) {
        if value.isEmpty {
            kcDel(account)
            d.removeObject(forKey: account)
            return
        }
        if kcSet(account, value) {
            d.removeObject(forKey: account)
        } else {
            put(account, value)
        }
    }

    // MARK: - 普通键

    func string(_ key: String) -> String { raw(key) }
    func string(_ key: String, or fallback: String) -> String {
        d.object(forKey: key) == nil ? fallback : raw(key)
    }
    func set(_ key: String, _ value: String) { put(key, value) }
    func removeKeys(_ keys: [String]) {
        for k in keys {
            d.removeObject(forKey: k)
            if k == "token" || k == "pin" { kcDel(k) }
        }
    }

    var token: String { secret("token") }
    func setToken(_ v: String) { setSecret("token", v) }
    var aid: String { raw("aid") }
    // MARK: - 多账号 VIN 隔离（按 aid / phone 分别保存，互不共用）

    private var vinAccountKey: String {
        let a = raw("aid")
        if !a.isEmpty { return "aid:" + a }
        let ph = raw("phone")
        if !ph.isEmpty { return "phone:" + ph }
        return "default"
    }
    private func vinMap() -> [String: String] {
        guard let data = d.data(forKey: "vinByAccount"),
              let m = try? JSONDecoder().decode([String: String].self, from: data) else { return [:] }
        return m
    }
    private func saveVinMap(_ m: [String: String]) {
        if let data = try? JSONEncoder().encode(m) { d.set(data, forKey: "vinByAccount") }
    }
    static func isValidVin(_ v: String) -> Bool {
        let up = v.uppercased()
        guard up.count == 17 else { return false }
        let allowed = CharacterSet(charactersIn: "ABCDEFGHJKLMNPRSTUVWXYZ0123456789")
        return up.unicodeScalars.allSatisfy { allowed.contains($0) }
    }
    var vin: String {
        let key = vinAccountKey
        var m = vinMap()
        if let v = m[key], !v.isEmpty { return v }
        // 旧版本单账号 VIN：迁移到当前账号名下，其它账号不会复用
        let legacy = raw("vin").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if !legacy.isEmpty {
            m[key] = legacy
            saveVinMap(m)
            d.removeObject(forKey: "vin")
            return legacy
        }
        return HQConfig.defaultVin
    }
    func setVin(_ v: String) {
        let clean = v.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        var m = vinMap()
        let key = vinAccountKey
        if clean.isEmpty { m.removeValue(forKey: key) } else { m[key] = clean }
        saveVinMap(m)
        d.removeObject(forKey: "vin")
    }
    var kcId: String { raw("kcId") }
    var phone: String { raw("phone") }

    /// 控车「服务安全密码」（6 位，与官方「红旗智联」一致）。
    /// 注意：上游 Android 的默认值 "989608" 是作者本人的 PIN（与 DEFAULT_VIN 一样遗留），不能沿用；
    /// 未设置时返回空串，页面会引导用户输入自己的密码。
    var pin: String {
        let v = secret("pin")
        if v == "989608" { kcDel("pin"); d.removeObject(forKey: "pin"); return "" }
        return v
    }
    func setPin(_ v: String) { setSecret("pin", v) }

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
