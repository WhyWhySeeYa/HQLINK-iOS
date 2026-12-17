import UIKit
import PhotosUI

private var imagePickerKey: UInt8 = 0

/// PHPickerViewController 封装：选单张图片（不需要相册权限）
final class ImagePicker: NSObject, PHPickerViewControllerDelegate {
    private var completion: ((UIImage?) -> Void)?

    static func pick(from vc: UIViewController, completion: @escaping (UIImage?) -> Void) {
        var cfg = PHPickerConfiguration()
        cfg.filter = .images
        cfg.selectionLimit = 1
        let picker = PHPickerViewController(configuration: cfg)
        let delegate = ImagePicker()
        delegate.completion = completion
        picker.delegate = delegate
        objc_setAssociatedObject(picker, &imagePickerKey, delegate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        DispatchQueue.main.async { vc.present(picker, animated: true) }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        let cb = completion
        completion = nil
        picker.dismiss(animated: true) {
            guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else {
                cb?(nil)
                return
            }
            provider.loadObject(ofClass: UIImage.self) { obj, _ in
                let img = obj as? UIImage
                DispatchQueue.main.async { cb?(img) }
            }
        }
    }
}
