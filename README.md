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

## UI：现代移动出行风格（全页面统一）

全 App 统一采用清爽简约的现代移动端视觉：浅灰背景、白色内容面板、克制的红色强调、标准底部导航；不依赖厚重玻璃、过强阴影或装饰性英文。

- 首页：紧凑问候/位置、车辆主卡、状态感知车锁操作、快捷控车网格、紧凑车况状态矩阵和驾驶数据摘要。
- 服务、我的、个人资料、急救呼叫、预约、权益、服务记录、保养计划、车辆档案、驾驶数据等页面统一标题栏、卡片、表单、Tab 与按钮规范。
- 地图页面保留地图本身，仅统一返回、定位、呼叫及地址摘要等浮层；弹层、Toast、更新提示、能力说明与登录页也使用同一视觉体系。
- 车辆状态面板展示车锁、车门、车窗、天窗、后备箱与空调；异常状态汇总提示，正常状态简洁显示。仅调整呈现，保留现有接口、数据与控车行为。

全页面 UI 重构已包含在 v0.0.0.32。IPA 已由 CI 构建；iOS 真机逐页验收仍待完成。样式母本为 `Resources/ui-modern.css`。`ios-glass.css` 仅提供安全区兼容，不决定主界面视觉。


### v0.0.0.33 交互修复

- 快捷车控中车锁使用单个上下文按钮：已锁定时显示「解锁」，未锁定时显示「锁车」；不再并列两个按钮。
- 首页驾驶数据改为三等分指标，去掉右侧箭头；入口文案改为「更多」。
- 急救呼叫跳转系统地图时目的地名称显示为「车辆定位」；地图桥支持目的地标题参数。
- 没有电话的地点显示「暂无电话」，无电话时隐藏底部操作栏的「打电话」按钮，避免只有电话图标造成误解。
- 胎压卡片可点击，弹窗显示左前/右前/左后/右后四轮胎压、状态及平均值；读取 `V021`–`V024` 四轮信号。


### v0.0.0.34 一键启动与空调温控

- 首页新增「一键启动」卡片：一键下发远程启动并同步开启空调，支持保存目标温度（16–32°C）与风量档位（1–7 档），也可仅开空调 / 仅熄火 / 一键关闭。
- 空调类指令通过 `controlAir` 桥走官方 `/ca-ac-control/public/control/control`（extendAttribute 数字键：20 电源、22 温度、23 风量），返回异常时回退到旧控车路径；「空调」快捷按钮同样使用已保存的温度与档位。
- 快捷控车中车锁保持单个按钮（已锁定显示解锁，未锁定显示锁车）；驾驶数据三等分、无箭头、入口文字「更多」；急救呼叫跳转地图目的地名称为「车辆定位」，无电话地点显示「暂无电话」；胎压卡片可点开四轮胎压弹窗。


### v0.0.0.35 交互优化

- 首页「常用功能」改为 4 列两排共 8 个：按本机使用次数从高到低排序（localStorage `hqlink_ctrl_usage`），次数相同或不足 8 个时按日常使用优先级补充（寻车/闪灯/后备箱/空调/远程启动/车窗/天窗/座椅加热等）。
- 服务页「充电服务 / 维保与权益」功能小栅格改为垂直+水平居中、等宽排布。
- 控车指令下发时按钮图标改为明显的红色脉冲闪烁（缩放 + 光圈 + 变红），并保留文字高亮。
- 「我的 → 关于红旗LINK」默认隐藏；1.2 秒内连续点击左上角标题区域 3 次后显示，并记入本地（`hqlink_about_unlocked`）。


### v0.0.0.36 修复

- 一键启动卡片中的「目标温度 / 风量档位」整块区域改为可点击按钮，点击直接打开空调设置面板；同时修复全新构建时一键启动按钮事件绑定漏挂的问题。
- 「关于红旗LINK」隐藏时同步去掉「检查更新」行底部分隔线；三连点解锁后分隔线恢复。


### v0.0.0.37 修复

- 一键启动空调指令改为先走与车锁/启动相同的 `ca-vehicle-control` 控车路径（携带 extendAttribute 温度/风量），失败时再回退官方 `ca-ac-control` 路径；解决车辆已启动但空调设置报「网络/车辆控制器异常」的问题。


### v0.0.0.38 修复

- 一键启动改为先下发空调温度/风量指令（车辆熄火状态下可执行），成功后再启动发动机；避免车辆启动后车端拒绝远程空调（VEH.HMI.0019 网络不佳 / 已启动不能远控）。


### v0.0.0.39 修复

- 空调指令改为完整两段重试：先走官方 `ca-ac-control` 接口并等待执行结果，失败后自动回退到 `ca-vehicle-control` 路径重试；常规控车空调类补充 `multiOperationFlag=true`。
- 控车失败提示附带错误码（如 `VEH.HMI.0019 网络不佳，请稍后再试`），便于继续定位车端拒绝原因。


### v0.0.0.40 修复

- 空调类指令改用官方 `ca-ac-control/public/control/polling` 查询执行结果（失败时兼容 `ca-vehicle-control` 轮询），避免把空调指令误判为失败。
- 所有控车错误提示附带错误码（`VEH.HMI.xxxx` 等）；空调两条路径都失败时会同时显示两条错误信息。


### v0.0.0.41 修复

- 空调设置增加第三种重试：官方 App 请求格式（source=user、isNeedVehStateOnResp、appId、multiOperationFlag、去除 tsp2 的 deviceId）走 `ca-vehicle-control`；空调失败提示会分别列出三种路径的错误，便于定位。


### v0.0.0.42 修复

- 空调指令在三种完整参数格式都失败后，继续探测简化/预设方案：仅电源、空参数、快速升温（常规与空调接口），任一成功即采用；失败提示按“方案(错误码)”列出。
- 简化方案成功时提示“温度/风量暂未生效”或“快速升温（预设模式）”，便于确认车端支持范围。


### v0.0.0.43 修复

- 从官方 iOS 红旗智联 6.1.01 包中确认 HS5 控车模板：`AC_CONTROL` 走 `ca-vehicle-control/public/control/control`，请求体仅含 `deviceId / multiOperationFlag=true / op / opType / pin / source=user / vin / extendAttribute`，温度风量为 `{"20":"1","22":["1",温度],"23":["1",风量]}`。
- 新增 `controlWidget` 桥并按该模板优先下发空调指令，再依次回退其他路径与简化方案。


### v0.0.0.44 修复

- 确认 HS5 空调电源指令 `{"20":"1"}` 可成功开启空调；在此基础上改为分项下发：单独设置温度 `{"22":["1",温度]}`、单独设置风量 `{"23":["1",风量]}`（常规/小组件模板两种格式），并分别提示哪一项生效。


### v0.0.0.45 修复

- 修复「车辆已启动但空调关闭」时点击主按钮“开启空调”反而触发关闭空调/熄火的问题；现在只有空调开启时主按钮才是“一键关闭”。
- 移除会造成 PIN 错误/请求超时/VEH.CTRL.0021 的多方案探测；空调改为干净的分步流程：`{"20":"1"}` 开电源 → 单独 `{"22":["1",温度]}` → 单独 `{"23":["1",风量]}`，指令间留间隔并在 0021 时等待重试一次，再启动发动机。


### v0.0.0.46 修复

- 风量指令已生效，温度改为按官方习惯的一位小数格式发送（如 `"26.0"` → `{"22":["1","26.0"]}`），失败再回退整数格式 `"26"`。


### v0.0.0.47 修复

- 从官方二进制确认温度编码带 `T` 前缀（`T%.0f`，小组件模板示例 `T14`），温度改为发送 `{"22":["1","T26"]}`。
- 缩短指令间隔（0.6 秒）并将控车轮询间隔从 1.2 秒降到 0.7 秒，加快一键启动整体流程。


### v0.0.0.48 修复

- 急救呼叫：所有地点导航跳转地图时，目的地名称改为该地点名称（如交警队/派出所/医院名称），不再固定显示「车辆定位」；仅车辆位置入口使用「车辆定位」。


### v0.0.0.49 驾驶数据页面优化

- 历史行程卡片左下角只保留路线图标，不再显示经纬度数字。
- 行程详情弹窗的起点/终点改为显示逆地理编码后的位置名称，下方显示经纬度。
- 修复行程详情弹窗底部内容（评价/备注/关闭按钮）被截断且无法滑动的问题，弹层支持惯性滚动。
- 驾驶数据顶部「累计里程 / 累计行程次数」增加字段回退（driveSta 与历史接口多字段、深层查找）。
- 历史行程列表滑到底部自动加载下一页；内容不足一屏时自动续载。
- 评估后确认驾驶数据页文字偏小（大量 8–9px），统一提升到 10–14px 的可读层级。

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
