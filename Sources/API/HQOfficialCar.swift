import Foundation

/// 从官方车辆详情（queryDefaultVinByUserId）响应里探测「官方车图 / 3D 车模」URL。
/// 官方字段名未被公开文档记录（源码注释只提到"官方车图"），因此按值特征扫描：
///   - 图片：http(s) 且路径以 .png/.jpg/.jpeg/.webp 结尾
///   - 模型：http(s) 且路径以 .glb/.gltf 结尾
/// 并按字段路径关键词打分，挑出最像「车辆外观图」的一张。
enum HQOfficialCar {
    struct Found {
        let img: String
        let glb: String
        let keys: String
        let candidates: String
    }

    static func scan(vi: [String: Any], full: [String: Any]) -> Found {
        var images: [(String, String)] = []
        var glbs: [String] = []

        func walk(_ obj: Any, _ path: String) {
            if let dict = obj as? [String: Any] {
                for (k, v) in dict { walk(v, path.isEmpty ? k : path + "." + k) }
            } else if let arr = obj as? [Any] {
                for (i, v) in arr.enumerated() { walk(v, "\(path)[\(i)]") }
            } else if let s = obj as? String, s.hasPrefix("http") {
                let low = s.lowercased()
                let p = low.components(separatedBy: "?").first ?? low
                if p.hasSuffix(".glb") || p.hasSuffix(".gltf") {
                    if !glbs.contains(s) { glbs.append(s) }
                } else if p.hasSuffix(".png") || p.hasSuffix(".jpg") || p.hasSuffix(".jpeg") || p.hasSuffix(".webp") {
                    images.append((path, s))
                }
            }
        }
        walk(vi, "")
        if images.isEmpty && glbs.isEmpty { walk(full, "") }

        let bad = ["avatar", "head", "logo", "icon", "banner", "qr", "sprite", "dealer", "favicon"]
        let good = ["car", "model", "series", "vehicle", "veh", "img", "image", "pic", "photo", "cover", "appearance", "exterior"]

        func score(_ path: String) -> Int {
            let lp = path.lowercased()
            var sc = 0
            for g in good where lp.contains(g) { sc += 2 }
            for b in bad where lp.contains(b) { sc -= 6 }
            return sc
        }
        let best = images.max(by: { score($0.0) < score($1.0) })
        let img = (best != nil && score(best!.0) >= 0) ? best!.1 : ""

        let keys = vi.keys.sorted().joined(separator: ",")
        let cand = images.map { "\($0.0)=\($0.1)" }.joined(separator: " ; ")
        return Found(img: img, glb: glbs.first ?? "", keys: keys, candidates: String(cand.prefix(1200)))
    }
}
