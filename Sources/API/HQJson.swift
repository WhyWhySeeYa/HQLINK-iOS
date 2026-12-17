import Foundation

/// JSON 小工具：用于生成 canEvaluateJavaScript 的字面量，以及解析接口返回。
enum HQJson {
    /// 把任意 JSON 可序列化值编码为 JS 字面量（对象 / 数组 / 字符串 / 数字 / 布尔 / null）。
    /// 统一包一层数组再剥掉首尾括号，各种标量都能走同一路径。
    static func literal(_ value: Any) -> String {
        if isValid(value),
           let data = try? JSONSerialization.data(withJSONObject: [value], options: []),
           var s = String(data: data, encoding: .utf8), s.count >= 2 {
            s.removeFirst()
            s.removeLast()
            return s
        }
        return "null"
    }

    private static func isValid(_ value: Any) -> Bool {
        if value is String || value is NSNumber { return true }
        return JSONSerialization.isValidJSONObject([value])
    }

    /// 编码为一个 JSON 文本（用于 setPhone / importSession 这类「返回 JSON 字符串」的桥方法）。
    static func stringify(_ value: Any) -> String {
        if isValid(value),
           let data = try? JSONSerialization.data(withJSONObject: value, options: []),
           let s = String(data: data, encoding: .utf8) {
            return s
        }
        return "{}"
    }

    static func object(_ text: String) -> [String: Any]? {
        guard let data = text.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data, options: [])) as? [String: Any]
    }

    /// 近似 Android org.json 的 optString：字符串直接用，数字转字符串，其它返回 ""
    static func str(_ v: Any?) -> String {
        if let s = v as? String { return s }
        if let n = v as? NSNumber { return n.stringValue }
        return ""
    }
}
