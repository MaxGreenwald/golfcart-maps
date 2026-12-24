import Foundation

/// Product IDs and entitlement rules for native iOS StoreKit 2 subscriptions.
/// Kept Foundation-only so Linux CI (ios/tests/main.swift) can verify entitlement logic directly.
enum GCMStoreKitPolicy {
    static let monthlyProductID = "com.matchimus.golfcartmaps.unlimited.monthly"
    static let productIDs: [String] = [monthlyProductID]
    static let fallbackDisplayPrice = "$1.00"

    static func isKnownProduct(_ id: String) -> Bool {
        productIDs.contains(id)
    }

    struct EntitlementSnapshot: Equatable {
        let productID: String
        let revocationDate: Date?
        let expirationDate: Date?
    }

    /// Picks the active, non-revoked, non-expired entitlement for a known product.
    /// If multiple exist, chooses the one with the latest expiration date (or non-expiring).
    static func activeEntitlement(from snapshots: [EntitlementSnapshot], now: Date = Date()) -> EntitlementSnapshot? {
        let valid = snapshots.filter { snap in
            guard isKnownProduct(snap.productID) else { return false }
            if snap.revocationDate != nil { return false }
            if let exp = snap.expirationDate, exp <= now { return false }
            return true
        }
        return valid.max { a, b in
            let ae = a.expirationDate ?? Date.distantFuture
            let be = b.expirationDate ?? Date.distantFuture
            return ae < be
        }
    }

    static func entitlementPayload(for active: EntitlementSnapshot?, fallbackExpSeconds: Int? = nil) -> [String: Any] {
        guard let active else {
            return ["paid": false]
        }
        var res: [String: Any] = [
            "paid": true,
            "product": active.productID,
            "source": "apple_iap",
        ]
        if let exp = active.expirationDate {
            res["exp"] = Int(exp.timeIntervalSince1970)
        } else if let fb = fallbackExpSeconds {
            res["exp"] = fb
        }
        return res
    }
}
