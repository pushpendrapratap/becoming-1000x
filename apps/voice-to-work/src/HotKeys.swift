// Registers the global keyboard shortcuts. What each one does is in AppModel.begin.
// Carbon is old, but its hot keys need no Accessibility permission and never see other keystrokes.

import Carbon.HIToolbox

/// The ways to start a capture. The raw value travels through Carbon as the hot key's id.
enum Shortcut: UInt32, CaseIterable {
    /// Record, then review the draft.
    case record = 0
    /// Record, then save straight to the Inbox.
    case quickNote = 1
    /// Record, and include the text selected in the frontmost app.
    case withSelection = 2

    var label: String {
        switch self {
        case .record: return "⌃⌥Space"
        case .quickNote: return "⌃⌥I"
        case .withSelection: return "⌃⌥⇧Space"
        }
    }
    fileprivate var keyCode: Int { self == .quickNote ? kVK_ANSI_I : kVK_Space }
    fileprivate var modifiers: Int { controlKey | optionKey | (self == .withSelection ? shiftKey : 0) }
}

/// "VTWK", so that the handler can tell our hot keys from anyone else's.
private let signature: UInt32 = 0x5654_574B

final class HotKeys {
    private(set) var registered = [EventHotKeyRef]()
    /// Labels of shortcuts that another app already owns.
    private(set) var failures = [String]()
    private var handler: EventHandlerRef?
    private let action: (Shortcut) -> Void

    init(_ action: @escaping (Shortcut) -> Void) {
        self.action = action
        var type = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        // A C callback cannot capture self, so it arrives as the `user` pointer.
        InstallEventHandler(
            GetApplicationEventTarget(),
            { _, event, user in
                guard let user, let event else { return OSStatus(eventNotHandledErr) }
                var id = EventHotKeyID()
                GetEventParameter(
                    event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                    MemoryLayout<EventHotKeyID>.size, nil, &id)
                guard id.signature == signature, let shortcut = Shortcut(rawValue: id.id) else {
                    return OSStatus(eventNotHandledErr)
                }
                Unmanaged<HotKeys>.fromOpaque(user).takeUnretainedValue().action(shortcut)
                return noErr
            }, 1, &type, Unmanaged.passUnretained(self).toOpaque(), &handler)
        for shortcut in Shortcut.allCases {
            var ref: EventHotKeyRef?
            let status = RegisterEventHotKey(
                UInt32(shortcut.keyCode), UInt32(shortcut.modifiers),
                EventHotKeyID(signature: signature, id: shortcut.rawValue),
                GetApplicationEventTarget(), 0, &ref)
            if status == noErr, let ref {
                registered.append(ref)
            } else {
                failures.append(shortcut.label)
            }
        }
    }
    deinit {
        for key in registered { UnregisterEventHotKey(key) }
        if let handler { RemoveEventHandler(handler) }
    }
}
