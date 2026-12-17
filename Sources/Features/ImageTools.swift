import UIKit

/// 图片处理：居中裁方 + 缩放成 JPEG（对应 Android 的 createBitmap 中心裁剪 + createScaledBitmap + JPEG 0.86）
enum ImageTools {
    /// 居中裁成正方形 → 缩放到 side 像素 → JPEG
    static func centerSquareJPEG(_ image: UIImage, side: CGFloat, quality: CGFloat) -> Data? {
        guard let cg = normalized(image) else { return nil }
        let w = CGFloat(cg.width)
        let h = CGFloat(cg.height)
        let s = min(w, h)
        let rect = CGRect(x: (w - s) / 2, y: (h - s) / 2, width: s, height: s)
        guard let cropped = cg.cropping(to: rect) else { return nil }
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = true
        let out = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: fmt).image { _ in
            UIImage(cgImage: cropped).draw(in: CGRect(x: 0, y: 0, width: side, height: side))
        }
        return out.jpegData(compressionQuality: quality)
    }

    /// 长边超过 maxSide 时等比缩小（微信/相册大图先缩到 1600 再识别二维码）
    static func scaledDown(_ image: UIImage, maxSide: CGFloat) -> UIImage {
        let w = image.size.width
        let h = image.size.height
        let m = max(w, h)
        if m <= maxSide || m <= 0 { return image }
        let s = maxSide / m
        let target = CGSize(width: floor(w * s), height: floor(h * s))
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = true
        return UIGraphicsImageRenderer(size: target, format: fmt).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
    }

    /// 保留透明通道的缩小（官方车图 PNG 常用透明底棚拍）
    static func scaledDownAlpha(_ image: UIImage, maxSide: CGFloat) -> UIImage {
        let w = image.size.width
        let h = image.size.height
        let m = max(w, h)
        if m <= maxSide || m <= 0 { return image }
        let s = maxSide / m
        let target = CGSize(width: floor(w * s), height: floor(h * s))
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = false
        return UIGraphicsImageRenderer(size: target, format: fmt).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
    }

    /// 统一方向（EXIF）后返回像素尺寸的 CGImage
    private static func normalized(_ image: UIImage) -> CGImage? {
        if image.imageOrientation == .up, let cg = image.cgImage { return cg }
        let px = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = true
        let rendered = UIGraphicsImageRenderer(size: px, format: fmt).image { _ in
            image.draw(in: CGRect(origin: .zero, size: px))
        }
        return rendered.cgImage
    }
}
