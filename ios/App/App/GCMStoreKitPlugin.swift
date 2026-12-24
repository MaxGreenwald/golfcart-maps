import Foundation
import Capacitor
import StoreKit

/// Native iOS StoreKit 2 bridge for Golf Cart Map Unlimited ($1/month auto-renewable subscription).
/// JS side: public/pay.js calls window.gcmPlug('GCMStoreKit', ...).
@objc(GCMStoreKit)
public class GCMStoreKitPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GCMStoreKit"
    public let jsName = "GCMStoreKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getEntitlement", returnType: CAPPluginReturnPromise),
    ]

    private var updatesTask: Task<Void, Never>?

    override public func load() {
        if #available(iOS 15.0, *) {
            updatesTask = Task.detached { [weak self] in
                for await result in Transaction.updates {
                    if case .verified(let tx) = result {
                        await tx.finish()
                    }
                    await self?.pushEntitlementToWeb()
                }
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    @objc func getProduct(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.resolve(["ok": false, "available": false])
            return
        }
        let id = call.getString("id") ?? GCMStoreKitPolicy.monthlyProductID
        guard GCMStoreKitPolicy.isKnownProduct(id) else {
            call.reject("unknown product")
            return
        }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.resolve(["ok": false, "available": true])
                    return
                }
                call.resolve([
                    "ok": true,
                    "available": true,
                    "product": [
                        "id": product.id,
                        "displayName": product.displayName,
                        "displayPrice": product.displayPrice,
                        "description": product.description,
                    ],
                ])
            } catch {
                call.resolve(["ok": false, "available": true])
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.reject("StoreKit 2 requires iOS 15 or newer")
            return
        }
        let id = call.getString("id") ?? GCMStoreKitPolicy.monthlyProductID
        guard GCMStoreKitPolicy.isKnownProduct(id) else {
            call.reject("unknown product")
            return
        }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("product not found")
                    return
                }
                let result = try await product.purchase()
                switch result {
                case .success(let verification):
                    switch verification {
                    case .verified(let tx):
                        await tx.finish()
                        var payload = await Self.currentEntitlementPayload()
                        if (payload["paid"] as? Bool) != true {
                            let snap = GCMStoreKitPolicy.EntitlementSnapshot(
                                productID: tx.productID,
                                revocationDate: tx.revocationDate,
                                expirationDate: tx.expirationDate
                            )
                            payload = GCMStoreKitPolicy.entitlementPayload(
                                for: GCMStoreKitPolicy.activeEntitlement(from: [snap]),
                                fallbackExpSeconds: Int(Date().timeIntervalSince1970) + 31 * 86400
                            )
                        }
                        payload["ok"] = true
                        call.resolve(payload)
                        await self.pushEntitlementToWeb()
                    case .unverified:
                        call.reject("unverified transaction")
                    }
                case .pending:
                    call.resolve(["ok": false, "pending": true, "paid": false])
                case .userCancelled:
                    call.resolve(["ok": false, "cancelled": true, "paid": false])
                @unknown default:
                    call.resolve(["ok": false, "paid": false])
                }
            } catch {
                call.reject("purchase failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.resolve(["ok": false, "paid": false])
            return
        }
        Task {
            do {
                try await AppStore.sync()
                var payload = await Self.currentEntitlementPayload()
                payload["ok"] = true
                call.resolve(payload)
                await self.pushEntitlementToWeb()
            } catch {
                call.reject("restore failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func getEntitlement(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.resolve(["paid": false])
            return
        }
        Task {
            call.resolve(await Self.currentEntitlementPayload())
        }
    }

    @available(iOS 15.0, *)
    private static func currentEntitlementPayload() async -> [String: Any] {
        var snaps: [GCMStoreKitPolicy.EntitlementSnapshot] = []
        for await result in Transaction.currentEntitlements {
            guard case .verified(let tx) = result else { continue }
            snaps.append(GCMStoreKitPolicy.EntitlementSnapshot(
                productID: tx.productID,
                revocationDate: tx.revocationDate,
                expirationDate: tx.expirationDate
            ))
        }
        let active = GCMStoreKitPolicy.activeEntitlement(from: snaps)
        return GCMStoreKitPolicy.entitlementPayload(
            for: active,
            fallbackExpSeconds: Int(Date().timeIntervalSince1970) + 31 * 86400
        )
    }

    @available(iOS 15.0, *)
    private func pushEntitlementToWeb() async {
        let payload = await Self.currentEntitlementPayload()
        notifyListeners("entitlement", data: payload)
        guard let jsonData = try? JSONSerialization.data(withJSONObject: payload),
              let jsonStr = String(data: jsonData, encoding: .utf8) else { return }
        await MainActor.run { [weak self] in
            self?.bridge?.eval(js: "window.PAY&&window.PAY.syncNativeEntitlement&&window.PAY.syncNativeEntitlement(\(jsonStr));0")
        }
    }
}
