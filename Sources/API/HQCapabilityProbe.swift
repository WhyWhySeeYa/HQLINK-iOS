import Foundation

/// 从官方登录 / 车辆详情响应里自动探测「本车支持的远控功能类型」——
/// 与红旗智联一致：以服务端返回的数据为准，而不是本地按车系/年款猜测。
/// 官方字段名未公开，因此按值特征扫描：数组/字符串里出现的 opType 枚举名、或以 opType 为 key 的布尔字段。
enum HQCapabilityProbe {
    static let knownTypes: Set<String> = [
        "UNLOCK", "LOCK", "FIND_VEHICLE", "LIGHT_FLASH", "TRUNK", "WINDOW", "SUNROOF", "SUNSHADE_SWITCH",
        "AC_CONTROL", "RAPID_HEATING", "RAPID_COOLING", "AIR_PURIFICATION", "NATURAL_VENTILATION", "AC_DEFROST",
        "INTERIORLIGHTS", "HOSTSEAT_HEAT", "VICESEAT_HEAT", "DRIVER_SEAT_VENTILATION", "PASSENGER_SEAT_VENTILATION",
        "EXTERNAL_REARVIEW_MIRROR_HEATING", "ENGINE", "SENTRY_MODE", "FRAGRANCE_SWITCH", "SEAT_CLOSE"
    ]

    struct Found {
        let types: [String]
        let diag: String
    }

    static func scan(_ root: [String: Any]) -> Found {
        var found = Set<String>()

        func walk(_ obj: Any, _ path: String) {
            if let dict = obj as? [String: Any] {
                for (k, v) in dict {
                    let up = k.uppercased()
                    if knownTypes.contains(up) {
                        if let b = v as? Bool { if b { found.insert(up) }; continue }
                        if let n = v as? NSNumber { if n.boolValue { found.insert(up) }; continue }
                    }
                    walk(v, path.isEmpty ? k : path + "." + k)
                }
            } else if let arr = obj as? [Any] {
                for (i, v) in arr.enumerated() { walk(v, "\(path)[\(i)]") }
            } else if let s = obj as? String {
                let up = s.uppercased()
                if knownTypes.contains(up) { found.insert(up) }
            }
        }
        walk(root, "")

        // 结构诊断（展示在「关于」页，便于确认官方字段名）
        var diag = ""
        if let data = root["data"] as? [String: Any] {
            diag += "data=" + data.keys.sorted().joined(separator: ",")
            if let list = data["vehicleInfoVO"] as? [[String: Any]], let first = list.first {
                diag += " | vo0=" + first.keys.sorted().joined(separator: ",")
                if let vi = first["vehicleInfo"] as? [String: Any] {
                    diag += " | vi=" + vi.keys.sorted().joined(separator: ",")
                }
                if let rel = first["vehAccRelVo"] as? [String: Any] {
                    diag += " | rel=" + rel.keys.sorted().joined(separator: ",")
                }
            }
        }
        let types = found.sorted()
        if !types.isEmpty { diag += " | 功能命中=" + types.joined(separator: ",") }
        return Found(types: types, diag: String(diag.prefix(1500)))
    }
}
