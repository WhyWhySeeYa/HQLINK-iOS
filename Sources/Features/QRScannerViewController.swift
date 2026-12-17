import UIKit
import AVFoundation

enum ScanOutcome {
    case text(String)
    case cancelled
    case denied
}

/// 扫码页（对应 Android ScanActivity + ZXing）：AVFoundation 实时识别二维码
final class QRScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onFinish: ((ScanOutcome) -> Void)?

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "hq.scan")
    private var preview: AVCaptureVideoPreviewLayer?
    private var finished = false

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let p = AVCaptureVideoPreviewLayer(session: session)
        p.videoGravity = .resizeAspectFill
        p.frame = view.bounds
        view.layer.addSublayer(p)
        preview = p

        let title = UILabel()
        title.text = "扫一扫二维码"
        title.textColor = .white
        title.font = .systemFont(ofSize: 17, weight: .semibold)
        title.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(title)

        let close = UIButton(type: .system)
        close.setTitle("取消", for: .normal)
        close.setTitleColor(.white, for: .normal)
        close.titleLabel?.font = .systemFont(ofSize: 16, weight: .medium)
        close.translatesAutoresizingMaskIntoConstraints = false
        close.addTarget(self, action: #selector(onClose), for: .touchUpInside)
        view.addSubview(close)

        NSLayoutConstraint.activate([
            title.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 14),
            title.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            close.centerYAnchor.constraint(equalTo: title.centerYAnchor),
            close.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16)
        ])

        authorizeAndStart()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        sessionQueue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
    }

    private func authorizeAndStart() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configureAndRun()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] ok in
                DispatchQueue.main.async {
                    if ok { self?.configureAndRun() } else { self?.finish(.denied) }
                }
            }
        default:
            finish(.denied)
        }
    }

    private func configureAndRun() {
        sessionQueue.async { [weak self] in
            guard let self = self else { return }
            self.session.beginConfiguration()
            if self.session.canSetSessionPreset(.high) { self.session.sessionPreset = .high }
            if let dev = AVCaptureDevice.default(for: .video),
               let input = try? AVCaptureDeviceInput(device: dev),
               self.session.canAddInput(input) {
                self.session.addInput(input)
            }
            let output = AVCaptureMetadataOutput()
            if self.session.canAddOutput(output) {
                self.session.addOutput(output)
                output.setMetadataObjectsDelegate(self, queue: .main)
                if output.availableMetadataObjectTypes.contains(.qr) {
                    output.metadataObjectTypes = [.qr]
                }
            }
            self.session.commitConfiguration()
            if !self.session.isRunning { self.session.startRunning() }
        }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        guard !finished else { return }
        for obj in metadataObjects {
            if let code = obj as? AVMetadataMachineReadableCodeObject, code.type == .qr,
               let s = code.stringValue, !s.isEmpty {
                finish(.text(s))
                return
            }
        }
    }

    @objc private func onClose() {
        finish(.cancelled)
    }

    private func finish(_ outcome: ScanOutcome) {
        if finished { return }
        finished = true
        let cb = onFinish
        onFinish = nil
        sessionQueue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
        dismiss(animated: true) { cb?(outcome) }
    }
}
