// The menu-bar icon, its menu and the floating panel window.
// What the panel shows is in PanelView.swift; what happens is in AppModel.swift.

import AppKit
import SwiftUI

/// Borderless windows refuse keyboard focus by default. The panel has text boxes, so it needs it.
class Panel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

@MainActor class AppDelegate: NSObject, NSApplicationDelegate {
    let model = AppModel()
    var hotKeys: HotKeys?
    var status: NSStatusItem!
    var panel: Panel!
    var menu = NSMenu()

    func applicationDidFinishLaunching(_ notification: Notification) {
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        status.button?.target = self
        status.button?.action = #selector(click)
        status.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
        showRecording(false)
        menu.addItem(withTitle: "Voice to Work", action: #selector(openPanel), keyEquivalent: "")
            .target = self
        menu.addItem(
            withTitle: "Record / Stop     ⌃⌥Space", action: #selector(toggle), keyEquivalent: ""
        ).target = self
        menu.addItem(withTitle: "Inbox", action: #selector(inbox), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Preferences", action: #selector(settings), keyEquivalent: "").target =
            self
        menu.addItem(.separator())
        menu.addItem(
            withTitle: "Quit Voice to Work", action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q")
        // This app has no visible menu bar of its own, but ⌘C, ⌘V and friends only work in the text
        // boxes if a main menu defines them.
        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        let edit = NSMenuItem()
        let actions = NSMenu(title: "Edit")
        mainMenu.addItem(appItem)
        appItem.submenu = menu
        mainMenu.addItem(edit)
        edit.submenu = actions
        for (name, action, key) in [
            ("Undo", "undo:", "z"), ("Redo", "redo:", "Z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
            ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a"),
        ] {
            actions.addItem(withTitle: name, action: NSSelectorFromString(action), keyEquivalent: key)
        }
        NSApp.mainMenu = mainMenu
        panel = Panel(
            contentRect: NSRect(x: 0, y: 0, width: 558, height: 504), styleMask: [.borderless],
            backing: .buffered, defer: false)
        panel.isReleasedWhenClosed = false
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let host = NSHostingView(rootView: PanelView(model: model))
        host.sizingOptions = []
        panel.contentView = host
        model.present = { [weak self] compact in self?.show(compact: compact) }
        model.dismiss = { [weak self] in self?.panel.orderOut(nil) }
        model.showRecording = { [weak self] on in self?.showRecording(on) }
        hotKeys = HotKeys { [weak self] shortcut in self?.model.handle(shortcut) }
        if let failures = hotKeys?.failures, !failures.isEmpty {
            model.shortcutProblem =
                "Shortcut unavailable: " + failures.joined(separator: ", ") + ". Use the menu bar."
        }
        if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--ui-test" {
            let folder = URL(fileURLWithPath: CommandLine.arguments[2])
            model.go(.home)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.runScreenTest(folder: folder) }
        } else {
            openPanel()
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openPanel()
        return true
    }

    func showRecording(_ on: Bool) {
        status.button?.image = NSImage(
            systemSymbolName: on ? "stop.circle.fill" : "waveform",
            accessibilityDescription: "Voice to Work")
        status.button?.contentTintColor = on ? .systemRed : nil
        status.button?.toolTip = on ? "Stop recording" : "Voice to Work · right-click for menu"
    }

    @objc func openPanel() { model.go(model.page == .review ? .review : .home) }
    @objc func toggle() { model.handle(.record) }
    @objc func inbox() { model.go(.inbox) }
    @objc func settings() { model.go(.settings) }
    /// Left click opens, hides or stops a recording. Right click shows the menu.
    @objc func click() {
        if NSApp.currentEvent?.type == .rightMouseUp, let b = status.button {
            menu.popUp(positioning: nil, at: NSPoint(x: 0, y: b.bounds.height + 4), in: b)
        } else if model.listening {
            model.stop()
        } else if panel.isVisible && !model.busy && !model.rewriting {
            model.close()
        } else {
            openPanel()
        }
    }

    /// Shows the panel on the screen with the pointer. The compact size is the small recorder at the
    /// bottom of the screen. It stays inactive so that the app being dictated into keeps its focus.
    func show(compact: Bool) {
        let rect =
            (NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main)?
            .visibleFrame ?? NSRect(x: 0, y: 0, width: 1000, height: 800)
        let w: CGFloat = compact ? 426 : 558
        let h: CGFloat = compact ? 110 : 504
        panel.setFrame(
            NSRect(
                x: rect.midX - w / 2, y: compact ? rect.minY + 48 : rect.midY - h / 2, width: w, height: h),
            display: true)
        if !compact, let app = NSWorkspace.shared.frontmostApplication, app.processIdentifier != getpid() {
            model.contextTarget = app
        }
        if compact {
            panel.orderFrontRegardless()
        } else {
            NSApp.activate(ignoringOtherApps: true)
            panel.makeKeyAndOrderFront(nil)
        }
    }
}
