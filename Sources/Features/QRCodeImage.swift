import UIKit
import CoreImage
import CoreImage.CIFilterBuiltins
import Vision

/// 二维码生成 / 解码（对应 Android QRCodeUtil：720px PNG、纠错 M、margin 2、深色 #0D1A2F）
enum QRCodeImage {
    static func pngBase64(_ text: String, size: CGFloat) -> String {
        guard !text.isEmpty else { return "" }
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let out = filter.outputImage else { return "" }
        let extent = out.extent
        let modules = Int(extent.width.rounded())
        guard modules > 0 else { return "" }

        let color = CIFilter.falseColor()
        color.inputImage = out
        color.color0 = CIColor(red: CGFloat(0x0D) / 255.0, green: CGFloat(0x1A) / 255.0, blue: CGFloat(0x2F) / 255.0)
        color.color1 = CIColor(red: 1, green: 1, blue: 1)
        guard let colored = color.outputImage else { return "" }
        let ctx = CIContext()
        guard let cg = ctx.createCGImage(colored, from: extent) else { return "" }

        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = true
        let img = UIGraphicsImageRenderer(size: CGSize(width: size, height: size), format: fmt).image { context in
            context.cgContext.interpolationQuality = .none
            let content = size * CGFloat(modules) / CGFloat(modules + 4)
            let margin = (size - content) / 2
            UIImage(cgImage: cg).draw(in: CGRect(x: margin, y: margin, width: content, height: content))
        }
        guard let png = img.pngData() else { return "" }
        return png.base64EncodedString()
    }

    static func decodeQR(_ image: UIImage) -> String? {
        let img = ImageTools.scaledDown(image, maxSide: 1600)
        guard let cg = img.cgImage else { return nil }
        let req = VNDetectBarcodesRequest()
        req.symbologies = [.qr]
        let handler = VNImageRequestHandler(cgImage: cg, options: [:])
        do {
            try handler.perform([req])
            if let results = req.results {
                for obs in results {
                    if let b = obs as? VNBarcodeObservation, let s = b.payloadStringValue, !s.isEmpty {
                        return s
                    }
                }
            }
        } catch {
        }
        return nil
    }
}
