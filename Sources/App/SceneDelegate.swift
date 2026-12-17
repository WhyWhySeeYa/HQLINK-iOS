import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var webVC: WebViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        let vc = WebViewController()
        w.rootViewController = vc
        w.backgroundColor = UIColor(red: 237.0 / 255.0, green: 241.0 / 255.0, blue: 248.0 / 255.0, alpha: 1)
        w.makeKeyAndVisible()
        window = w
        webVC = vc
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        webVC?.notifyResume()
    }
}
