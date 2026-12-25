import AppKit

/// The menu that chooses a model. Used by Tutor Settings, Examiner Settings and the "Study" sheet.
///
/// It shows what is saved at once and adds the provider's own list a moment later, so a sheet
/// never waits for a provider. Without a list the choice can still be made with "Other…".
@MainActor final class ModelPicker: NSPopUpButton, NSMenuDelegate {
    /// The id to save. Empty while no model is chosen, and then the provider's default is used.
    var chosen: String { selectedItem?.representedObject as? String ?? last }
    /// The choice to go back to when "Other…" is cancelled.
    private var last = ""
    private var mustChoose = false
    private var asking: Task<Void, Never>?

    /// Show the saved choice, then what `ask` finds. `mustChoose` is for an API, which has no default.
    func offer(_ saved: String, mustChoose: Bool = false, ask: @escaping () async throws -> ModelList) {
        asking?.cancel()
        self.mustChoose = mustChoose
        isEnabled = true
        fill(nil, keeping: saved, status: "Loading the models…")
        asking = Task { [weak self] in
            do {
                let list = try await ask()
                guard let self, !Task.isCancelled else { return }
                fill(list, keeping: chosen)
            } catch {
                guard let self, !Task.isCancelled else { return }
                fill(
                    nil, keeping: chosen, status: "The models could not be loaded",
                    reason: (error as? GradeFailure ?? .connection).message)
            }
        }
    }

    /// For a provider without models, or none at all.
    func clear() {
        asking?.cancel()
        last = ""
        removeAllItems()
        addItem(withTitle: "—")
        isEnabled = false
    }

    private func fill(_ list: ModelList?, keeping id: String, status: String? = nil, reason: String = "") {
        guard let menu else { return }
        last = id
        menu.delegate = self
        menu.autoenablesItems = false
        menu.removeAllItems()
        let standard = list?.standard ?? ""
        add(mustChoose ? "Choose a model" : standard.isEmpty ? "Default" : "Default · " + standard, id: "")
        menu.addItem(.separator())
        let models = list?.models ?? []
        for model in models where !model.earlier { add(model.name, id: model.id, about: model.about) }
        let earlier = models.filter(\.earlier)
        if !earlier.isEmpty { menu.addItem(.sectionHeader(title: "Earlier versions")) }
        for model in earlier { add(model.name, id: model.id) }
        // Typed by hand, or saved and not offered any more. It stays until something else is chosen.
        if !id.isEmpty, !models.contains(where: { $0.id == id }) { add(id, id: id) }
        if let status {
            let item = NSMenuItem(title: status, action: nil, keyEquivalent: "")
            item.subtitle = reason
            item.isEnabled = false
            menu.addItem(item)
        }
        menu.addItem(.separator())
        let other = NSMenuItem(title: "Other…", action: #selector(typeName), keyEquivalent: "")
        other.target = self
        menu.addItem(other)
        select(menu.items.first { $0.representedObject as? String == id })
    }

    private func add(_ title: String, id: String, about: String = "") {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.representedObject = id
        if !about.isEmpty { item.subtitle = about }
        menu?.addItem(item)
    }

    func menuWillOpen(_ menu: NSMenu) { last = chosen }

    /// For a model that is too new, or too private, to be on the list.
    @objc private func typeName() {
        let alert = NSAlert()
        alert.messageText = "Which model?"
        alert.informativeText =
            "Type its name as the provider writes it. A name has letters, digits, dots and dashes only."
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = last
        alert.accessoryView = field
        alert.addButton(withTitle: "Use")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        let isUsed = alert.runModal() == .alertFirstButtonReturn
        let name = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        if isUsed, TutorMessages.validModel(name) {
            last = name
            if !itemArray.contains(where: { $0.representedObject as? String == name }) { add(name, id: name) }
        } else if isUsed, !name.isEmpty {
            NSSound.beep()
        }
        select(itemArray.first { $0.representedObject as? String == last })
    }
}
