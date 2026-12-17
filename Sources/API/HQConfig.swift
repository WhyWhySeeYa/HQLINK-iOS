import Foundation

/// 常量（与 Android 版 Api.java / Updater.java 保持一致，勿改请求相关取值）
enum HQConfig {
    static let host = "https://fawtsp-appgw.faw.cn"
    static let hqApp = "https://hqapp.faw.cn/fawcshop"

    static let aesKey = "12A63EDBA74F77CF"
    static let aesIV = "51C1A11FFB006C10"
    static let appKey = "7261076202"
    static let appVer = "6.1.01"
    static let appVerCode = "2026120213"
    static let p12Pass = "car123"
    static let defaultVin = ""

    /// 与 Android OkHttp 默认 UA 一致，避免网关侧风控差异
    static let userAgent = "okhttp/4.12.0"

    /// 更新检查只认本仓库的 GitHub Releases（不再读上游 Android 的 surge 清单）
    static let releasesLatestAPI = "https://api.github.com/repos/WhyWhySeeYa/HQLINK-iOS/releases/latest"
    /// iOS 版更新下载页（方案 A：检查到新版本时在浏览器打开）
    static let iosReleasesURL = "https://github.com/WhyWhySeeYa/HQLINK-iOS/releases"

    static let webEntry = "hqapp://local/index.html"
}
