import Foundation
import CommonCrypto

/// 与 Android Api.java 相同的 AES-128-CBC / PKCS5Padding（PKCS7 等价）
enum HQCrypto {
    static func aesEncryptBase64(_ plain: String) -> String {
        let input = Data(plain.utf8)
        let key = Data(HQConfig.aesKey.utf8)
        let iv = Data(HQConfig.aesIV.utf8)
        let inLen = input.count
        guard key.count == kCCKeySizeAES128, iv.count == kCCBlockSizeAES128 else { return "" }
        let outCap = inLen + kCCBlockSizeAES128

        var out = Data(count: outCap)
        var outLen = 0
        let status: CCCryptorStatus = out.withUnsafeMutableBytes { outBuf in
            input.withUnsafeBytes { inBuf in
                key.withUnsafeBytes { keyBuf in
                    iv.withUnsafeBytes { ivBuf in
                        CCCrypt(CCOperation(kCCEncrypt),
                                CCAlgorithm(kCCAlgorithmAES),
                                CCOptions(kCCOptionPKCS7Padding),
                                keyBuf.baseAddress, key.count,
                                ivBuf.baseAddress,
                                inBuf.baseAddress, inLen,
                                outBuf.baseAddress, outCap,
                                &outLen)
                    }
                }
            }
        }
        guard status == kCCSuccess, outLen > 0, outLen <= outCap else { return "" }
        return out.prefix(outLen).base64EncodedString()
    }

    static func nonce() -> String {
        UUID().uuidString.replacingOccurrences(of: "-", with: "")
    }

    static func atsCode(signt: Int64, nonce: String) -> String {
        aesEncryptBase64("\(signt)\(nonce)")
    }

    static func encPin(_ pin: String) -> String {
        aesEncryptBase64(pin)
    }
}
