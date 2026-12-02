import Foundation
import LocalAuthentication
import Security
import UIKit

@MainActor
final class ParentPurchaseAuthorization {
    enum Language {
        case traditionalChinese, english

        init(_ preference: String?) {
            self = preference == "en" ? .english : .traditionalChinese
        }

        func text(_ chinese: String, _ english: String) -> String {
            self == .english ? english : chinese
        }
    }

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
    private var authenticationContext: LAContext?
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
        let context = authenticationContext
        authenticationContext = nil
        context?.invalidate()
        if let alert = inputPrompt?.alert {
            alert.dismiss(animated: false)
            finishInput(alert, values: nil)
        }
    }

    func authorize(from presenter: UIViewController?, language: Language) async -> [String: Any] {
        guard UIApplication.shared.applicationState == .active,
              authenticationContext == nil, inputPrompt == nil else {
            return ["status": "cancelled"]
        }
        session = nil
        let context = LAContext()
        context.localizedCancelTitle = language.text("取消", "Cancel")
        authenticationContext = context
        defer {
            if authenticationContext === context { authenticationContext = nil }
            context.invalidate()
        }
        do {
            var pinRecord = try loadPIN()
            if let lockedUntil = pinRecord?.lockedUntil {
                guard lockedUntil <= Date() else { return ["status": "locked"] }
                pinRecord?.lockedUntil = nil
                pinRecord?.failedAttempts = 0
            }

            let policy = LAPolicy.deviceOwnerAuthentication
            var policyError: NSError?
            guard context.canEvaluatePolicy(policy, error: &policyError) else {
                return authenticationFailure(policyError)
            }
            let reason = language.text("請家長驗證身分以開啟大人幫手。", "Verify your identity to open Grown-up Help.")
            let authenticated = try await context.evaluatePolicy(policy, localizedReason: reason)
            guard authenticationContext === context, UIApplication.shared.applicationState != .background else {
                return ["status": "cancelled"]
            }
            guard authenticated else { return ["status": "authenticationFailed"] }

            if var record = pinRecord {
                guard let values = await requestInput(
                    from: presenter, title: language.text("家長 PIN", "Parent PIN"),
                    message: language.text("請輸入設定的 6 位數家長 PIN。", "Enter the 6-digit Parent PIN."),
                    fields: [language.text("家長 PIN", "Parent PIN")],
                    submitTitle: language.text("驗證", "Verify"), language: language,
                    canSubmit: { Self.validPIN($0[0]) }
                ), authenticationContext === context, UIApplication.shared.applicationState == .active else {
                    return ["status": "cancelled"]
                }
                guard values[0] == record.pin else {
                    record.failedAttempts += 1
                    if record.failedAttempts >= 5 { record.lockedUntil = Date().addingTimeInterval(60) }
                    try savePIN(record)
                    return ["status": record.lockedUntil == nil ? "invalidPIN" : "locked"]
                }
                try savePIN(PINRecord(pin: record.pin))
            }
            session = UUID()
            expiresAt = ProcessInfo.processInfo.systemUptime + 120
            return ["status": "authorized", "hasPIN": pinRecord != nil]
        } catch {
            guard authenticationContext === context else { return ["status": "cancelled"] }
            return authenticationFailure(error)
        }
    }

    private func authenticationFailure(_ error: Error?) -> [String: Any] {
        switch (error as? LAError)?.code {
        case .userCancel, .systemCancel, .appCancel: return ["status": "cancelled"]
        case .passcodeNotSet: return ["status": "passcodeNotSet"]
        case .authenticationFailed: return ["status": "authenticationFailed"]
        default: return ["status": "unavailable"]
        }
    }

    func configure(remove: Bool, from presenter: UIViewController?, language: Language) async -> [String: Any] {
        guard let authorizedSession = currentSession, inputPrompt == nil else { return ["status": "cancelled"] }
        do {
            if remove {
                let result = SecItemDelete(keychainItem as CFDictionary)
                guard result == errSecSuccess || result == errSecItemNotFound else {
                    throw KeychainError.unavailable
                }
            } else {
                let title = try loadPIN() == nil
                    ? language.text("設定家長 PIN", "Set Parent PIN")
                    : language.text("更改家長 PIN", "Change Parent PIN")
                guard let values = await requestInput(
                    from: presenter, title: title,
                    message: language.text(
                        "請輸入並確認 6 位數 PIN。設定後，家長需完成裝置驗證並輸入此 PIN。",
                        "Enter and confirm a 6-digit PIN. Verify with your device and enter this PIN to open Grown-up Help."
                    ),
                    fields: [language.text("新家長 PIN", "New Parent PIN"),
                             language.text("再次輸入家長 PIN", "Confirm Parent PIN")],
                    submitTitle: language.text("儲存 PIN", "Save PIN"), language: language,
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
        fields: [String], submitTitle: String, language: Language,
        canSubmit: @escaping ([String]) -> Bool
    ) async -> [String]? {
        guard let presenter, presenter.viewIfLoaded?.window != nil,
              presenter.presentedViewController == nil else { return nil }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        for label in fields {
            alert.addTextField { field in
                field.placeholder = label
                field.accessibilityLabel = label
                field.keyboardType = .numberPad
                field.isSecureTextEntry = true
            }
        }
        alert.addAction(UIAlertAction(title: language.text("取消", "Cancel"), style: .cancel) { [weak self, weak alert] _ in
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

    private static func validPIN(_ pin: String) -> Bool {
        pin.utf8.count == 6 && pin.utf8.allSatisfy { (48...57).contains($0) }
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
