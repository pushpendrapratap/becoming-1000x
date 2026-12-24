// Reads and replaces the selected text of another app through macOS Accessibility.
// Nothing here watches or polls. AppModel calls it once, when the user asks for the selection.

import AppKit

struct Selection {
    let target: AXUIElement
    let pid: pid_t
    let text: String

    /// The selection in the focused control of a process. Nil without Accessibility permission, for
    /// password fields, for selections over 4,000 characters and for apps that do not expose their text.
    static func read(_ pid: pid_t) -> Selection? {
        guard AXIsProcessTrusted() else { return nil }
        let app = AXUIElementCreateApplication(pid)
        // An app that is not responding must not freeze the start of a recording.
        AXUIElementSetMessagingTimeout(app, 0.25)
        guard let object = attribute(app, kAXFocusedUIElementAttribute),
            CFGetTypeID(object) == AXUIElementGetTypeID()
        else { return nil }
        let field = object as! AXUIElement
        guard (attribute(field, kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole,
            let text = attribute(field, kAXSelectedTextAttribute) as? String, text.count <= 4000,
            !text.isEmpty
        else { return nil }
        return Selection(target: field, pid: pid, text: text)
    }

    /// Replaces the selection, but only if the same text is still selected in the same control.
    func replace(_ value: String) -> Bool {
        guard let current = Self.read(pid), CFEqual(current.target, target), current.text == text else {
            return false
        }
        return AXUIElementSetAttributeValue(
            target, kAXSelectedTextAttribute as CFString, value as CFString) == .success
    }

    private static func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
        var result: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
        return result
    }
}
