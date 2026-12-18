import Foundation

/// 对应 Android Api.Result
struct HQResult {
    var code: Int = 0
    var body: String = ""
    var ok: Bool = false
    var error: String = ""
    var sessionExpired: Bool = false

    /// 对应 MainActivity.messageOf(Api.Result)
    func message() -> String {
        if !error.isEmpty { return error }
        if body.isEmpty { return "网络异常，请重试" }
        if let o = HQJson.object(body) {
            if let m = HQResult.firstMessage(o), !m.isEmpty { return HQResult.withCode(m, o) }
            if let res = o["result"] as? [String: Any] {
                if let m = HQResult.firstMessage(res), !m.isEmpty { return HQResult.withCode(m, res) }
            }
        }
        return "请求失败（HTTP \(code)）"
    }

    static func withCode(_ m: String, _ o: [String: Any]) -> String {
        for k in ["errorCode", "errCode", "statusCode"] {
            let v = HQJson.str(o[k])
            if !v.isEmpty && v != "0" && v != "000000" && v != "null" { return m + "（" + v + "）" }
        }
        return m
    }

    static func firstMessage(_ o: [String: Any]) -> String? {
        for k in ["errorMessage", "statusMessage", "errMessage", "message"] {
            if let v = o[k] as? String, !v.isEmpty, v != "null" { return v }
        }
        return nil
    }

    /// 对应 MainActivity.resultJson(Api.Result)
    func dict() -> [String: Any] {
        var o: [String: Any] = ["ok": ok, "code": code, "expired": sessionExpired, "body": body]
        if !ok { o["msg"] = message() }
        return o
    }
}
