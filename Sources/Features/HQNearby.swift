import Foundation
import MapKit

/// 「紧急呼救」附近地点搜索：用系统 MapKit（国内数据来自高德）按车辆当前位置查附近的
/// 交警 / 派出所 / 医院 / 红旗 4S / 汽修 / 保险公司，替代上游写死的马鞍山和县静态列表。
enum HQNearby {
    private static let queries: [String: String] = [
        "traffic": "交警",
        "police": "派出所",
        "hospital": "医院",
        "dealer": "红旗4S店",
        "repair": "汽车维修",
        "insurance": "保险公司"
    ]

    private static let tags: [String: String] = [
        "traffic": "交警",
        "police": "派出所",
        "hospital": "医院",
        "dealer": "红旗4S店",
        "repair": "汽车维修",
        "insurance": "保险"
    ]

    static func search(category: String, lat: Double, lng: Double, completion: @escaping ([[String: Any]]) -> Void) {
        guard let q = queries[category] else {
            DispatchQueue.main.async { completion([]) }
            return
        }
        let center = CLLocationCoordinate2D(latitude: lat, longitude: lng)
        let region = MKCoordinateRegion(center: center, latitudinalMeters: 30000, longitudinalMeters: 30000)
        let req = MKLocalSearch.Request()
        req.naturalLanguageQuery = q
        req.region = region
        let tag = tags[category] ?? ""
        MKLocalSearch(request: req).start { response, _ in
            var out: [[String: Any]] = []
            if let items = response?.mapItems {
                for it in items.prefix(20) {
                    let name = it.name ?? ""
                    if name.isEmpty { continue }
                    let c = it.placemark.coordinate
                    if !CLLocationCoordinate2DIsValid(c) { continue }
                    let addr = it.placemark.title ?? ""
                    var item: [String: Any] = [
                        "name": name,
                        "tel": it.phoneNumber ?? "",
                        "addr": addr,
                        "tag": tag,
                        "lat": c.latitude,
                        "lng": c.longitude
                    ]
                    if category == "insurance" {
                        if name.contains("人寿") || name.contains("寿险") {
                            item["kind"] = "life"
                        } else {
                            item["kind"] = "auto"
                        }
                    }
                    out.append(item)
                }
            }
            DispatchQueue.main.async { completion(out) }
        }
    }
}
