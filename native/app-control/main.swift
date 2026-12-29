// MoonVane App Control: sees and uses one app at a time on the Mac, for MoonVane's main process (plan CU3, decision
// 2405's guard in src/main/other-apps). It is an app of its own so that macOS gives it, and not MoonVane or a
// terminal, the two permissions this takes. It decides nothing: which app may be used is settled before it is asked.
// It speaks lines of JSON over the socket it is given, one request at a time, and quits when that closes.

import AppKit
import ApplicationServices
import ScreenCaptureKit
import Security

struct Failure: Error { let text: String }

// MARK: Who asks

/// The app this one stands in: MoonVane.app/Contents/Helpers/MoonVane App Control.app.
let enclosing = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().standardizedFileURL

/// Refuses any program but the MoonVane this is packed in: whoever is answered here has this app's permissions.
func checkPeer(_ fd: Int32) throws {
    var token = audit_token_t()
    var size = socklen_t(MemoryLayout<audit_token_t>.size)
    guard getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) == 0 else {
        throw Failure(text: "the other end of the socket has no name")
    }
    let audit = withUnsafeBytes(of: &token) { Data($0) }
    var code: SecCode?
    guard SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributeAudit: audit] as CFDictionary, [], &code) == errSecSuccess,
        let code, SecCodeCheckValidity(code, [], nil) == errSecSuccess
    else { throw Failure(text: "the other end of the socket isn't signed") }
    var file: SecStaticCode?
    var path: CFURL?
    guard SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file,
        SecCodeCopyPath(file, [], &path) == errSecSuccess, let path,
        (path as URL).standardizedFileURL.path == enclosing.path
    else { throw Failure(text: "only the MoonVane this is packed in can use it") }
}

// MARK: Which app

struct Found: Encodable {
    let id: String
    let name: String
    let path: String
    /// `apple`, the maker's team, or nil for one that nobody vouches for, such as an app you built.
    let signer: String?
    let running: Bool
}

func signer(of url: URL) -> String? {
    var file: SecStaticCode?
    guard SecStaticCodeCreateWithPath(url as CFURL, [], &file) == errSecSuccess, let file else { return nil }
    // Its resources can be gigabytes, and don't say who made it.
    let quick = SecCSFlags(rawValue: kSecCSDoNotValidateResources)
    func meets(_ text: String) -> Bool {
        var wanted: SecRequirement?
        guard SecRequirementCreateWithString(text as CFString, [], &wanted) == errSecSuccess else { return false }
        return SecStaticCodeCheckValidity(file, quick, wanted) == errSecSuccess
    }
    if meets("anchor apple") { return "apple" }
    guard meets("anchor apple generic") else { return nil }
    var info: CFDictionary?
    let signing = SecCSFlags(rawValue: kSecCSSigningInformation)
    guard SecCodeCopySigningInformation(file, signing, &info) == errSecSuccess else { return nil }
    return (info as? [String: Any])?[kSecCodeInfoTeamIdentifier as String] as? String
}

func nameOf(_ url: URL) -> String {
    let shown = FileManager.default.displayName(atPath: url.path)
    return shown.hasSuffix(".app") ? String(shown.dropLast(4)) : shown
}

/// One path for each app, however it is written: Safari's, for one, is a link.
func settled(_ url: URL) -> URL { url.resolvingSymlinksInPath().standardizedFileURL }

func running(_ path: String) -> NSRunningApplication? {
    NSWorkspace.shared.runningApplications.first { app in
        [app.bundleURL, app.executableURL].contains { $0.map(settled)?.path == path }
    }
}

/// The app that a program lies in; the program itself when it is in none, such as one you just built.
func whole(_ url: URL) -> URL {
    var up = url
    while up.path != "/" {
        if up.pathExtension == "app" { return up }
        up.deleteLastPathComponent()
    }
    return url
}

func found(_ url: URL) -> Found? {
    let url = whole(settled(url))
    let isApp = url.pathExtension == "app"
    guard isApp || FileManager.default.isExecutableFile(atPath: url.path) else { return nil }
    // A program without an id goes by its path, which no other has.
    guard let id = isApp ? Bundle(url: url)?.bundleIdentifier : url.path else { return nil }
    return Found(id: id, name: nameOf(url), path: url.path, signer: signer(of: url), running: running(url.path) != nil)
}

/// The apps that `what` names: a path, an id, or a name as the Finder shows it.
func find(_ what: String) -> [Found] {
    if what.hasPrefix("/") { return [found(URL(fileURLWithPath: what))].compactMap { $0 } }
    var urls = NSWorkspace.shared.urlsForApplications(withBundleIdentifier: what)
    if urls.isEmpty {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let folders = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", home + "/Applications"]
        let installed = folders.flatMap { folder in
            // A folder that isn't there holds none.
            ((try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? [])
                .filter { $0.hasSuffix(".app") }.map { URL(fileURLWithPath: folder + "/" + $0) }
        }
        let open = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.compactMap(\.bundleURL)
        urls = (installed + open).filter { nameOf($0).localizedCaseInsensitiveCompare(what) == .orderedSame }
    }
    var seen = Set<String>()
    return urls.compactMap(found).filter { seen.insert($0.path).inserted }
}

func target(_ path: String) throws -> NSRunningApplication {
    guard let app = running(path) else { throw Failure(text: "The app isn't open.") }
    return app
}

@MainActor func open(_ path: String) async throws {
    guard path.hasSuffix(".app") else { throw Failure(text: "It isn't an app. Start it with a command, then look at it.") }
    let how = NSWorkspace.OpenConfiguration()
    // You go on with what you do.
    how.activates = false
    _ = try await NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: path), configuration: how)
}

// MARK: What it shows

func attribute(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(e, name as CFString, &value) == .success ? value : nil
}

func text(_ e: AXUIElement, _ name: String) -> String? {
    guard let s = attribute(e, name) as? String, !s.isEmpty else { return nil }
    return String(s.prefix(500))
}

func children(_ e: AXUIElement) -> [AXUIElement] { attribute(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }

func frame(_ e: AXUIElement) -> CGRect? {
    guard let p = attribute(e, kAXPositionAttribute), let s = attribute(e, kAXSizeAttribute),
        CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID()
    else { return nil }
    var point = CGPoint.zero
    var size = CGSize.zero
    guard AXValueGetValue(p as! AXValue, .cgPoint, &point), AXValueGetValue(s as! AXValue, .cgSize, &size) else { return nil }
    return CGRect(origin: point, size: size)
}

/// What a person reads on it, or what it is called for one who can't see it.
func label(_ e: AXUIElement) -> String {
    for name in [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute, kAXHelpAttribute] {
        if let said = text(e, name) { return said }
    }
    if let title = attribute(e, kAXTitleUIElementAttribute), CFGetTypeID(title) == AXUIElementGetTypeID() {
        return text(title as! AXUIElement, kAXValueAttribute) ?? ""
    }
    return ""
}

func isSecret(_ e: AXUIElement) -> Bool { text(e, kAXSubroleAttribute) == kAXSecureTextFieldSubrole }

func value(_ e: AXUIElement) -> String? {
    if isSecret(e) { return nil }
    let held = attribute(e, kAXValueAttribute)
    if let s = held as? String { return s.isEmpty ? nil : String(s.prefix(500)) }
    return (held as? NSNumber)?.stringValue
}

struct Part: Encodable {
    let role: String
    let name: String
    let value: String?
    let enabled: Bool
    let depth: Int
    /// In the window's own points, from its top left; nil for one that has no place there.
    let at: [Double]?
}

struct Seen: Encodable {
    let title: String
    let size: [Double]
    let parts: [Part]
    /// There was more than is told.
    let cut: Bool
}

/// The most of a window that is told at once.
let mostParts = 600
/// What was last told of each app: a part's number is its place here.
var told: [String: [AXUIElement]] = [:]

func window(_ app: NSRunningApplication) throws -> AXUIElement {
    guard AXIsProcessTrusted() else { throw Failure(text: "Accessibility isn't allowed for MoonVane App Control.") }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(root, 3)
    for name in [kAXFocusedWindowAttribute, kAXMainWindowAttribute] {
        if let one = attribute(root, name), CFGetTypeID(one) == AXUIElementGetTypeID() { return one as! AXUIElement }
    }
    guard let first = (attribute(root, kAXWindowsAttribute) as? [AXUIElement])?.first else {
        throw Failure(text: "The app has no window.")
    }
    return first
}

/// Groups that only hold other parts say nothing, so they aren't told.
func says(_ role: String, _ name: String, _ value: String?) -> Bool {
    if !name.isEmpty || value != nil { return true }
    return [kAXButtonRole, kAXTextFieldRole, kAXTextAreaRole, kAXCheckBoxRole, kAXRadioButtonRole, kAXPopUpButtonRole, kAXSliderRole, kAXComboBoxRole]
        .contains(role)
}

func look(_ path: String, menus: Bool) throws -> Seen {
    let app = try target(path)
    let shown = try window(app)
    let place = frame(shown) ?? .zero
    var parts: [Part] = []
    var elements: [AXUIElement] = []
    var cut = false
    func walk(_ e: AXUIElement, _ depth: Int) {
        guard parts.count < mostParts else { cut = true; return }
        let role = text(e, kAXRoleAttribute) ?? ""
        let (name, held) = (label(e), value(e))
        let tells = says(role, name, held)
        if tells {
            let at = frame(e).map { [$0.minX - place.minX, $0.minY - place.minY, $0.width, $0.height].map(Double.init) }
            let enabled = attribute(e, kAXEnabledAttribute) as? Bool ?? true
            parts.append(Part(role: role, name: name, value: held, enabled: enabled, depth: depth, at: at))
            elements.append(e)
        }
        guard depth < 40 else { cut = true; return }
        for child in children(e) { walk(child, depth + (tells ? 1 : 0)) }
    }
    if menus {
        let root = AXUIElementCreateApplication(app.processIdentifier)
        guard let bar = attribute(root, kAXMenuBarAttribute), CFGetTypeID(bar) == AXUIElementGetTypeID() else {
            throw Failure(text: "The app has no menus.")
        }
        // The first is the Apple menu, which is the system's: it can lock or shut down the Mac.
        for menu in children(bar as! AXUIElement).dropFirst() { walk(menu, 0) }
    } else {
        for child in children(shown) { walk(child, 0) }
    }
    told[path] = elements
    return Seen(title: label(shown), size: [Double(place.width), Double(place.height)], parts: parts, cut: cut)
}

@MainActor func picture(_ path: String) async throws -> String {
    guard CGPreflightScreenCaptureAccess() else {
        throw Failure(text: "Screen Recording isn't allowed for MoonVane App Control.")
    }
    let app = try target(path)
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
    let place = try frame(window(app))
    let mine = content.windows.filter { $0.owningApplication?.processID == app.processIdentifier && $0.windowLayer == 0 }
    // The window whose parts are told, which ScreenCaptureKit knows only by where it is.
    guard let one = mine.first(where: { $0.frame == place }) ?? mine.first(where: { $0.isOnScreen }) ?? mine.first else {
        throw Failure(text: "The app has no window.")
    }
    let filter = SCContentFilter(desktopIndependentWindow: one)
    let config = SCStreamConfiguration()
    // What Claude sees of a wider picture is no better.
    let scale = min(CGFloat(filter.pointPixelScale), 1280 / max(filter.contentRect.width, 1))
    config.width = Int(filter.contentRect.width * scale)
    config.height = Int(filter.contentRect.height * scale)
    config.showsCursor = false
    let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else {
        throw Failure(text: "The picture couldn't be made.")
    }
    return png.base64EncodedString()
}

// MARK: What it does

/// The part that was told as `on`, if it still has that name: the app can have changed since.
func part(_ path: String, _ on: Int, _ name: String) throws -> AXUIElement {
    _ = try target(path)
    guard let all = told[path], all.indices.contains(on) else { throw Failure(text: "[\(on)] isn't in the app.") }
    let e = all[on]
    guard text(e, kAXRoleAttribute) != nil else { throw Failure(text: "[\(on)] is no longer in the app.") }
    let now = label(e)
    guard now == name else { throw Failure(text: "[\(on)] is \"\(now)\" now.") }
    return e
}

func did(_ code: AXError, _ what: String) throws {
    guard code == .success else { throw Failure(text: "The app didn't take the \(what) (\(code.rawValue)).") }
}

func click(_ e: AXUIElement) throws {
    var names: CFArray?
    AXUIElementCopyActionNames(e, &names)
    let actions = names as? [String] ?? []
    for action in [kAXPressAction, kAXPickAction, kAXConfirmAction] where actions.contains(action) {
        return try did(AXUIElementPerformAction(e, action as CFString), "click")
    }
    for state in [kAXFocusedAttribute, kAXSelectedAttribute] {
        var can = DarwinBoolean(false)
        if AXUIElementIsAttributeSettable(e, state as CFString, &can) == .success, can.boolValue {
            return try did(AXUIElementSetAttributeValue(e, state as CFString, kCFBooleanTrue), "click")
        }
    }
    throw Failure(text: "It can't be clicked.")
}

func fill(_ e: AXUIElement, _ words: String) throws {
    if isSecret(e) { throw Failure(text: "It holds a password, which only you type.") }
    try did(AXUIElementSetAttributeValue(e, kAXValueAttribute as CFString, words as CFString), "text")
}

/// Moves what `e` lies in by `pages` of what shows, up when negative.
func scroll(_ e: AXUIElement, _ pages: Double) throws {
    var up: AXUIElement? = e
    while let area = up {
        if let bar = attribute(area, kAXVerticalScrollBarAttribute), CFGetTypeID(bar) == AXUIElementGetTypeID(),
            let at = (attribute(bar as! AXUIElement, kAXValueAttribute) as? NSNumber)?.doubleValue,
            let shown = frame(area)?.height,
            let all = (attribute(area, kAXContentsAttribute) as? [AXUIElement])?.compactMap({ frame($0)?.height }).max(), all > shown
        {
            let to = min(max(at + pages * shown / (all - shown), 0), 1)
            return try did(AXUIElementSetAttributeValue(bar as! AXUIElement, kAXValueAttribute as CFString, to as CFNumber), "scroll")
        }
        let parent = attribute(area, kAXParentAttribute)
        up = parent.flatMap { CFGetTypeID($0) == AXUIElementGetTypeID() ? ($0 as! AXUIElement) : nil }
    }
    throw Failure(text: "Nothing around it scrolls.")
}

/// Keys go to the app alone, whatever is in front.
func key(_ path: String, _ code: CGKeyCode, _ flags: CGEventFlags, _ typed: String? = nil) throws {
    let app = try target(path)
    let root = AXUIElementCreateApplication(app.processIdentifier)
    if let focus = attribute(root, kAXFocusedUIElementAttribute), CFGetTypeID(focus) == AXUIElementGetTypeID(),
        isSecret(focus as! AXUIElement)
    {
        throw Failure(text: "A password is being asked for, which only you type.")
    }
    for down in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down) else {
            throw Failure(text: "The key couldn't be made.")
        }
        event.flags = flags
        if let typed {
            let units = Array(typed.utf16)
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event.postToPid(app.processIdentifier)
    }
}

let keyCodes: [String: CGKeyCode] = [
    "Enter": 36, "Tab": 48, "Space": 49, "Backspace": 51, "Escape": 53, "Delete": 117, "Home": 115, "End": 119,
    "PageUp": 116, "PageDown": 121, "ArrowLeft": 123, "ArrowRight": 124, "ArrowDown": 125, "ArrowUp": 126,
]
let modifiers: [String: CGEventFlags] = [
    "Cmd": .maskCommand, "Shift": .maskShift, "Option": .maskAlternate, "Control": .maskControl,
]

/// Such as `Enter` or `Cmd+Shift+ArrowLeft`.
func press(_ path: String, _ chord: String) throws {
    var names = chord.split(separator: "+").map(String.init)
    guard let last = names.popLast(), let code = keyCodes[last] else { throw Failure(text: "There is no key \(chord). A menu can do what a shortcut does.") }
    var flags: CGEventFlags = []
    for name in names {
        guard let one = modifiers[name] else { throw Failure(text: "There is no key \(chord).") }
        flags.insert(one)
    }
    try key(path, code, flags)
}

func enter(_ path: String, _ words: String) async throws {
    for letter in words {
        if letter == "\n" { try key(path, 36, []) } else { try key(path, 0, [], String(letter)) }
        try await Task.sleep(for: .milliseconds(20))
    }
}

// MARK: The requests

struct Request: Decodable {
    let ask: Int
    let `do`: String
    let what: String?
    let path: String?
    let on: Int?
    let name: String?
    let text: String?
    let key: String?
    let menus: Bool?
    let pages: Double?
}

struct Allowed: Encodable {
    let accessibility: Bool
    let recording: Bool
}

struct Answer<T: Encodable>: Encodable {
    let ask: Int
    let ok: T
}
struct Refusal: Encodable {
    let ask: Int
    let error: String
}

func given<T>(_ value: T?, _ name: String) throws -> T {
    guard let value else { throw Failure(text: "The request has no \(name).") }
    return value
}

@MainActor func answer(_ r: Request) async throws -> Data {
    func ok<T: Encodable>(_ value: T) throws -> Data { try JSONEncoder().encode(Answer(ask: r.ask, ok: value)) }
    let path = { try given(r.path, "path") }
    let one = { try part(path(), given(r.on, "on"), given(r.name, "name")) }
    switch r.do {
    case "allowed":
        return try ok(Allowed(accessibility: AXIsProcessTrusted(), recording: CGPreflightScreenCaptureAccess()))
    case "ask-to-be-allowed":
        let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        return try ok(Allowed(accessibility: AXIsProcessTrustedWithOptions(prompt), recording: CGRequestScreenCaptureAccess()))
    case "find": return try ok(find(given(r.what, "what")))
    case "open": try await open(path())
    case "look": return try ok(look(path(), menus: r.menus ?? false))
    case "picture": return try ok(try await picture(path()))
    case "click": try click(one())
    case "fill": try fill(one(), given(r.text, "text"))
    case "scroll": try scroll(one(), given(r.pages, "pages"))
    case "press": try press(path(), given(r.key, "key"))
    case "type": try await enter(path(), given(r.text, "text"))
    default: throw Failure(text: "There is no \(r.do).")
    }
    return try ok(true)
}

func words(_ error: Error) -> String { (error as? Failure)?.text ?? error.localizedDescription }

func connected(to path: String) throws -> Int32 {
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard fd >= 0, bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { throw Failure(text: "no socket") }
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
    let size = socklen_t(MemoryLayout<sockaddr_un>.size)
    let code = withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, size) }
    }
    guard code == 0 else { throw Failure(text: "MoonVane isn't there") }
    return fd
}

@MainActor func serve(_ handle: FileHandle) async throws {
    for try await line in handle.bytes.lines {
        let request = try JSONDecoder().decode(Request.self, from: Data(line.utf8))
        var said: Data
        do { said = try await answer(request) } catch {
            said = try JSONEncoder().encode(Refusal(ask: request.ask, error: words(error)))
        }
        said.append(10)
        try handle.write(contentsOf: said)
    }
}

signal(SIGPIPE, SIG_IGN)
NSApplication.shared.setActivationPolicy(.accessory)
Task { @MainActor in
    do {
        guard CommandLine.arguments.count == 2 else { throw Failure(text: "MoonVane starts this by itself.") }
        let fd = try connected(to: CommandLine.arguments[1])
        try checkPeer(fd)
        try await serve(FileHandle(fileDescriptor: fd, closeOnDealloc: true))
        exit(0)
    } catch {
        FileHandle.standardError.write(Data("MoonVane App Control: \(words(error))\n".utf8))
        exit(1)
    }
}
NSApplication.shared.run()
