# 红旗LINK for iOS（HQLINK-iOS）

非官方红旗车主 iOS 客户端 —— 由 Android 开源项目 [`z915088581/HQLINK_APP`](https://github.com/z915088581/HQLINK_APP) 移植。

界面复用原项目的 WebView 前端（HTML/CSS/JS + Three.js 3D 展台），原生层用 **Swift** 完整重写
（WKWebView + JS 桥、mTLS 网络层、证书固定、AES 签名、扫码、相册、二维码、地图、头像上传、控车轮询等）。

> 本项目为非官方开源项目，与一汽红旗无隶属或合作关系。所有商标、车型名称归其权利人所有。

## 功能

与原 Android 版一致：

- 车辆状态：车门、车锁、车窗、天窗、后备箱、胎压、油量、续航、位置等
- 车控：解闭锁、寻车、空调、车窗/天窗/后备箱控制等（以官方接口权限为准）
- 爱车展台：2D 静态图 / 2.5D 白底棚拍展台 / 3D 黑色方格展台
- 服务：服务预约、服务权益、服务记录、保养计划、附近门店
- 用车工具：保险到期提醒、保养提醒、违章/年检等常用入口
- 账号：官方短信验证码登录、扫码/同步码导入登录态、服务器时钟校准
- 个人资料：昵称 / 简介 / 头像（与官方「红旗智联」云端资料同步）

## 系统要求

- **iOS 15.0 及以上**（主要适配/验证目标为 **iOS 16**），仅 iPhone（竖屏）
- 网关使用私有 CA 且证书 CN 与连接域名不一致：通过 `pinned_leaf.der` 叶证书固定 + 以叶证书为锚重新评估 TLS 信任（等价 Android 的 pinnedTrustManager + hostnameVerifier）
- 未签名 IPA：需自签安装（爱思助手 / AltStore / Sideloadly，免费 Apple ID 7 天有效期）
  或 TrollStore（iOS 15.0–17.0）

## 下载

前往 [Releases](../../releases) 下载最新的 `HongqiLINK-<版本>-unsigned.ipa`。

### 关于更新（iOS 与 Android 的差异）

iOS 不允许 App 应用内安装 IPA：App 的「检查更新」只认**本仓库的 GitHub Releases**
（`api.github.com/repos/WhyWhySeeYa/HQLINK-iOS/releases/latest`，结果缓存 5 分钟；不再读取上游 Android 的更新清单），
tag 形如 `v0.0.0.20` 与版本号一致；点击「立即更新」会打开对应 Release 页面，请手动下载后用自签工具重签覆盖安装（不丢本地数据）。

## UI：最新 Liquid Glass 玻璃设计

- 界面沿用原项目的「液态玻璃 (Liquid Glass)」主题，并叠加一层 iOS 专用的 **Liquid Glass 增强层**
  （`Resources/web/ios-glass.css`，index.html 在 style.css 后引入）：
  更厚的半透明折射材质（`-webkit-backdrop-filter: blur() saturate() brightness()`，iOS 16 WebKit 可用）、
  镜面高光边 / 底部内阴影、胶囊形主按钮、悬浮 Dock、玻璃表单字段与底部弹层。
  同时适配 `prefers-reduced-transparency`（降低透明度时退化为不透明面板）。
- 在 iOS 26 设备上以新版 Xcode（iOS 26 SDK）构建时，系统级控件（弹窗、选择器、权限框）也会自动采用
  系统 Liquid Glass 外观；iOS 16 设备上则由上面的 WebView 玻璃层呈现视觉效果。
- 构建脚本会自动选择 runner 上最新的 Xcode。


### UI 2026 重新设计层

`Resources/ui-2026.css`（在 `ios-glass.css` 之后加载）——「Aurora Glass」设计系统：重做顶部问候/位置胶囊、爱车卡片（大字号车牌、聚光展台、三宫格数据）、圆形控车按钮、深色「全部控制」钮、分区标题红条、驾驶数据卡片、悬浮 Dock、弹层与登录页的圆角/阴影/字阶；只覆盖视觉，不改 DOM 与逻辑。

## 构建

需要 macOS + Xcode 15/16 + XcodeGen（CI 用 `brew install xcodegen`）：

```bash
# 1. 从上游 Android Release APK 提取 client.p12 + pinned_leaf.der（不入库）
bash scripts/extract-from-apk.sh

# 2. 生成工程
xcodegen generate

# 3. 编译（模拟器）+ 归档未签名包
xcodebuild -project HongqiLINK.xcodeproj -scheme HongqiLINK -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' \
  -archivePath build/HongqiLINK.xcarchive archive \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""

# 4. 打包未签名 IPA
mkdir -p build/Payload
cp -R build/HongqiLINK.xcarchive/Products/Applications/HongqiLINK.app build/Payload/
(cd build && zip -qry ../HongqiLINK-<version>-unsigned.ipa Payload)
```

GitHub Actions（`.github/workflows/ios.yml`）在 push main / tag / 手动触发时自动完成上述步骤并上传 artifact（tag 时发 Release）。

## 目录结构

```
HQLINK-iOS/
├─ project.yml                    # XcodeGen 工程定义
├─ Sources/
│  ├─ App/                        # AppDelegate / SceneDelegate
│  ├─ Web/                        # WKWebView 容器 + hqapp:// 资源 + JS 桥（35 个方法）
│  ├─ API/                        # HQClient(mTLS) / HQCrypto / HQApi / HQResult / HQConfig / HQJson
│  ├─ Storage/                    # HQStore（UserDefaults，键名同 Android）
│  ├─ Features/                   # 扫码 / 相册 / 二维码 / 图片处理 / 地图 / Toast
│  └─ Update/                     # 更新检查
├─ Resources/
│  ├─ ios-glass.css               # iOS Liquid Glass 增强层母本（patch 时同步到 web/）
│  ├─ web/                        # 前端资源（来自上游 assets/www + 6 处 iOS patch + 玻璃层）
│  ├─ certs/                      # client.p12 + pinned_leaf.der（构建时提取，不入库）
│  ├─ Assets.xcassets/            # App 图标 / 启动背景色
│  └─ Info.plist
├─ scripts/
│  ├─ extract-from-apk.sh         # 从上游 APK 提取证书
│  ├─ fetch-web.sh                # 重新同步上游前端资源并自动 patch
│  └─ patch-web.sh                # 6 处 iOS patch（幂等）
└─ .github/workflows/ios.yml      # macOS runner：编译 + 归档 + 未签名 IPA
```

### 前端相对 Android 的 6 处 patch

| 位置 | 改动 |
|---|---|
| `web/car3d.js` | `https://hqlink.local/glb/h5.glb` → `hqapp://local/h5.glb` |
| `web/app.js` `init()` | `N.boot()` 同步调用 → `await call('boot')` |
| `web/app.js` 修改手机号 | `N.setPhone(v)` → `await call('setPhone', v)` |
| `web/app.js` `openSyncSheet()` | `N.exportSession()` / `N.makeQr(code)` → `await call(...)` |
| `web/app.js` `applySyncCode()` | `N.importSession(v)` → `await call('importSession', v)` |

其余前端代码原样复用；`window.HQ` 由 WKUserScript 注入 Proxy shim，回调仍走 `window.__native(cbId, payload)`。

## 证书与安全说明

- 所有请求直连官方域名（`fawtsp-appgw.faw.cn`、`hqapp.faw.cn`），不经过任何第三方服务器；登录态/车辆数据只保存在本机。
- `client.p12`（口令 `car123`）与 `pinned_leaf.der` 属官方客户端私有证书材料，**不在本仓库提交**；
  `scripts/extract-from-apk.sh` 在构建时从上游 Release APK（`HQLINK_APP` v0.0.0.19）中提取。
  仅供个人学习研究使用，请勿用于商业或非法用途。
- 请求头（`os: android`、`devModel` 等）与 AES 密钥、`atsCode` 算法均与 Android 版保持逐字节一致（网关风控要求）。

## 开源协议

除非另有说明，本项目源码采用 MIT License。`Resources/web/h5.glb`、`car360/` 等素材不在 MIT 范围（见 [NOTICE](NOTICE)）。
原始 Android 项目：[z915088581/HQLINK_APP](https://github.com/z915088581/HQLINK_APP)（MIT）。

## 免责声明

本项目仅用于学习、研究与个人用车辅助，不得用于商业用途或非法用途。车辆远程控制功能存在风险，请在确保安全的前提下使用。
使用本项目产生的一切后果由使用者自行承担。
