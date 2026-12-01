import Foundation
import Security
import UIKit

@MainActor
final class ParentPurchaseAuthorization {
    private struct PINRecord: Codable {
        let pin: String
        var failedAttempts = 0
        var lockedUntil: Date?
    }

    private enum KeychainError: Error {
        case unavailable
    }

    private let keychainItem: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "tw.mic1201.littlecolorgarden.parent",
        kSecAttrAccount as String: "purchase-pin",
    ]
    private var authorizationAttempt: UUID?
    private var inputPrompt: (alert: UIAlertController, result: CheckedContinuation<[String]?, Never>)?
    private var session: UUID?
    private var expiresAt: TimeInterval = 0

    var currentSession: UUID? {
        guard UIApplication.shared.applicationState == .active,
              ProcessInfo.processInfo.systemUptime < expiresAt else { return nil }
        return session
    }

    func lock() {
        session = nil
        authorizationAttempt = nil
        if let alert = inputPrompt?.alert {
            alert.dismiss(animated: false)
            finishInput(alert, values: nil)
        }
    }

    func authorize(from presenter: UIViewController?) async -> [String: Any] {
        guard UIApplication.shared.applicationState == .active, authorizationAttempt == nil, inputPrompt == nil else {
            return ["status": "cancelled"]
        }
        session = nil
        let attempt = UUID()
        authorizationAttempt = attempt
        defer {
            if authorizationAttempt == attempt { authorizationAttempt = nil }
        }
        do {
            var pinRecord = try loadPIN()
            if let lockedUntil = pinRecord?.lockedUntil {
                guard lockedUntil <= Date() else { return ["status": "locked"] }
                pinRecord?.lockedUntil = nil
                pinRecord?.failedAttempts = 0
            }
            let left = Int.random(in: 12...89)
            let right = Int.random(in: 12...89)
            let answer = String(left * right)
            let hasPIN = pinRecord != nil
            let fields = [("答案 / Answer", false)] + (hasPIN ? [("家長 PIN / Parent PIN", true)] : [])
            guard let values = await requestInput(
                from: presenter, title: "家長驗證 / Parent Gate",
                message: "請家長輸入計算結果。\nGrown-ups, enter the result.\n\n\(left) × \(right) = ?",
                fields: fields, submitTitle: "驗證 / Verify", canSubmit: { values in
                    Self.validNumber(values[0], digits: 3...4) && (!hasPIN || Self.validPIN(values[1]))
                }
            ), authorizationAttempt == attempt, UIApplication.shared.applicationState == .active else {
                return ["status": "cancelled"]
            }
            guard values[0] == answer else { return ["status": "incorrectAnswer"] }
            if var record = pinRecord {
                guard values[1] == record.pin else {
                    record.failedAttempts += 1
                    if record.failedAttempts >= 5 { record.lockedUntil = Date().addingTimeInterval(60) }
                    try savePIN(record)
                    return ["status": record.lockedUntil == nil ? "invalidPIN" : "locked"]
                }
                try savePIN(PINRecord(pin: record.pin))
            }
            session = UUID()
            expiresAt = ProcessInfo.processInfo.systemUptime + 120
            return ["status": "authorized", "hasPIN": hasPIN]
        } catch {
            return ["status": "unavailable"]
        }
    }

    func configure(remove: Bool, from presenter: UIViewController?) async -> [String: Any] {
        guard let authorizedSession = currentSession, inputPrompt == nil else { return ["status": "cancelled"] }
        do {
            if remove {
                let result = SecItemDelete(keychainItem as CFDictionary)
                guard result == errSecSuccess || result == errSecItemNotFound else {
                    throw KeychainError.unavailable
                }
            } else {
                let title = try loadPIN() == nil ? "設定家長 PIN" : "更改家長 PIN"
                guard let values = await requestInput(
                    from: presenter, title: title,
                    message: "請輸入並確認 6 位數 PIN。設定後，家長需完成驗證題並輸入此 PIN。",
                    fields: [("新家長 PIN", true), ("再次輸入家長 PIN", true)], submitTitle: "儲存 PIN",
                    canSubmit: { Self.validPIN($0[0]) && $0[0] == $0[1] }
                ),
                      currentSession == authorizedSession else { return ["status": "cancelled"] }
                try savePIN(PINRecord(pin: values[0]))
            }
            return ["status": "saved", "hasPIN": !remove]
        } catch {
            return ["status": "unavailable"]
        }
    }

    private func requestInput(
        from presenter: UIViewController?, title: String, message: String,
        fields: [(label: String, secure: Bool)], submitTitle: String,
        canSubmit: @escaping ([String]) -> Bool
    ) async -> [String]? {
        guard let presenter, presenter.viewIfLoaded?.window != nil,
              presenter.presentedViewController == nil else { return nil }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        for fieldConfig in fields {
            alert.addTextField { field in
                field.placeholder = fieldConfig.label
                field.accessibilityLabel = fieldConfig.label
                field.keyboardType = .numberPad
                field.isSecureTextEntry = fieldConfig.secure
            }
        }
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { [weak self, weak alert] _ in
            self?.finishInput(alert, values: nil)
        })
        let submit = UIAlertAction(title: submitTitle, style: .default) { [weak self, weak alert] _ in
            let values = alert?.textFields?.map { $0.text ?? "" } ?? []
            let valid = values.count == fields.count && canSubmit(values)
            self?.finishInput(alert, values: valid ? values : nil)
        }
        submit.isEnabled = false
        alert.addAction(submit)
        for field in alert.textFields ?? [] {
            field.addAction(UIAction { [weak alert, weak submit] _ in
                let values = alert?.textFields?.map { $0.text ?? "" } ?? []
                submit?.isEnabled = values.count == fields.count && canSubmit(values)
            }, for: .editingChanged)
        }

        return await withCheckedContinuation { result in
            inputPrompt = (alert, result)
            presenter.present(alert, animated: true)
        }
    }

    private func finishInput(_ alert: UIAlertController?, values: [String]?) {
        guard let prompt = inputPrompt, prompt.alert === alert else { return }
        inputPrompt = nil
        prompt.alert.textFields?.forEach { $0.text = nil }
        prompt.result.resume(returning: values)
    }

    private static func validNumber(_ value: String, digits: ClosedRange<Int>) -> Bool {
        digits.contains(value.utf8.count) && value.utf8.allSatisfy { (48...57).contains($0) }
    }

    private static func validPIN(_ pin: String) -> Bool {
        validNumber(pin, digits: 6...6)
    }

    private func loadPIN() throws -> PINRecord? {
        var query = keychainItem
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let result = SecItemCopyMatching(query as CFDictionary, &item)
        if result == errSecItemNotFound { return nil }
        guard result == errSecSuccess, let data = item as? Data else { throw KeychainError.unavailable }
        return try JSONDecoder().decode(PINRecord.self, from: data)
    }

    private func savePIN(_ record: PINRecord) throws {
        let data = try JSONEncoder().encode(record)
        let attributes = [kSecValueData as String: data]
        let result = SecItemUpdate(keychainItem as CFDictionary, attributes as CFDictionary)
        if result == errSecSuccess { return }
        guard result == errSecItemNotFound else { throw KeychainError.unavailable }

        var item = keychainItem
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw KeychainError.unavailable }
    }
}
