// MoonVane App Control: sees and uses one app at a time on the Mac, for MoonVane's main process (plan CU3, decision
// 2405's guard in src/main/other-apps). It is an app of its own so that macOS gives it, and not MoonVane or a
// terminal, the two permissions this takes. It decides nothing: which app may be used is settled before it is asked.
// It speaks lines of JSON over the socket it is given, one request at a time, and quits when that closes.

import AppKit
import ApplicationServices
import Carbon.HIToolbox
import ScreenCaptureKit
import Security

struct Failure: Error { let text: String }

// MARK: Who asks

/// Refuses any program that isn't signed as MoonVane: whoever is answered here has this app's permissions. Anyone can sign
/// that name without a certificate, so it keeps out a program that finds this, not one made to use it (decision 2451).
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
    var info: CFDictionary?
    guard SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file,
        SecCodeCopySigningInformation(file, [], &info) == errSecSuccess,
        (info as? [String: Any])?[kSecCodeInfoIdentifier as String] as? String == "com.snuffish.moonvane"
    else { throw Failure(text: "only MoonVane can use it") }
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
    let signed = info as? [String: Any]
    // Apple's apps from the App Store, such as Xcode, are signed as anyone's there are; the store gives its ids to no one else.
    let fromStore = meets("anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.9] exists")
    let id = signed?[kSecCodeInfoIdentifier as String] as? String
    if fromStore && id?.hasPrefix("com.apple.") == true { return "apple" }
    return signed?[kSecCodeInfoTeamIdentifier as String] as? String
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

/// All it holds.
func value(_ e: AXUIElement) -> String? {
    if isSecret(e) { return nil }
    let held = attribute(e, kAXValueAttribute)
    if let s = held as? String { return s.isEmpty ? nil : s }
    return (held as? NSNumber)?.stringValue
}

struct Part: Encodable {
    let role: String
    let name: String
    let value: String?
    /// Its value is longer than is told.
    let more: Bool?
    let enabled: Bool
    let depth: Int
    /// In the window's own points, from its top left; nil for one that has no place there.
    let at: [Double]?
}

struct Seen: Encodable {
    /// Which look this is, for a part that is used later: another look gives other numbers.
    let look: Int
    let title: String
    let size: [Double]
    let parts: [Part]
    /// There was more than is told.
    let cut: Bool
}

/// The most of a window that is told at once.
let mostParts = 600
let mostLetters = 500
/// The most that is gone through for them, and how long that may take: MoonVane gives up after 30 s.
let mostVisits = 6000
let mostDepth = 100
let mostSeconds = 12.0
/// What each of the last looks told: a part's number is its place there.
var told: [Int: (path: String, parts: [AXUIElement])] = [:]
var looks = 0

let notTrusted = Failure(text: "Accessibility isn't allowed for MoonVane App Control.")

func window(_ app: NSRunningApplication) throws -> AXUIElement {
    guard AXIsProcessTrusted() else { throw notTrusted }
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

/// The parts under `roots`, top to bottom, with where each is from `corner`; without a corner, no part has a place.
func gather(_ roots: [AXUIElement], corner: CGPoint?) -> (parts: [Part], elements: [AXUIElement], cut: Bool) {
    var parts: [Part] = []
    var elements: [AXUIElement] = []
    var (cut, visits) = (false, 0)
    let until = Date().addingTimeInterval(mostSeconds)
    func walk(_ e: AXUIElement, _ depth: Int, _ shownDepth: Int) {
        visits += 1
        guard parts.count < mostParts, visits <= mostVisits, depth < mostDepth, Date() < until else { cut = true; return }
        let role = text(e, kAXRoleAttribute) ?? ""
        let (name, held) = (label(e), value(e))
        let tells = says(role, name, held)
        if tells {
            let at = corner.flatMap { corner in
                frame(e).map { [$0.minX - corner.x, $0.minY - corner.y, $0.width, $0.height].map(Double.init) }
            }
            let more = (held?.count ?? 0) > mostLetters ? true : nil
            let enabled = attribute(e, kAXEnabledAttribute) as? Bool ?? true
            let value = held.map { String($0.prefix(mostLetters)) }
            parts.append(Part(role: role, name: name, value: value, more: more, enabled: enabled, depth: shownDepth, at: at))
            elements.append(e)
        }
        for child in children(e) { walk(child, depth + 1, shownDepth + (tells ? 1 : 0)) }
    }
    for root in roots { walk(root, 0, 0) }
    return (parts, elements, cut)
}

func look(_ path: String, menus: Bool) throws -> Seen {
    let app = try target(path)
    let title: String
    let size: CGSize
    let got: (parts: [Part], elements: [AXUIElement], cut: Bool)
    if menus {
        guard AXIsProcessTrusted() else { throw notTrusted }
        let root = AXUIElementCreateApplication(app.processIdentifier)
        guard let bar = attribute(root, kAXMenuBarAttribute), CFGetTypeID(bar) == AXUIElementGetTypeID() else {
            throw Failure(text: "The app has no menus.")
        }
        title = ""
        size = .zero
        // The first is the Apple menu, which is the system's: it can lock or shut down the Mac.
        got = gather(Array(children(bar as! AXUIElement).dropFirst()), corner: nil)
    } else {
        let shown = try window(app)
        let place = frame(shown) ?? .zero
        title = label(shown)
        size = place.size
        got = gather(children(shown), corner: place.origin)
    }
    looks += 1
    told[looks] = (path, got.elements)
    told[looks - 20] = nil
    return Seen(look: looks, title: title, size: [Double(size.width), Double(size.height)], parts: got.parts, cut: got.cut)
}

/// The app's windows from the front to the back, by number: ScreenCaptureKit gives them in no order.
func windowNumbers(_ pid: pid_t, at place: CGRect, _ which: CGWindowListOption) -> [CGWindowID] {
    let all = CGWindowListCopyWindowInfo(which, kCGNullWindowID) as? [[String: Any]] ?? []
    return all.compactMap { one in
        guard one[kCGWindowOwnerPID as String] as? pid_t == pid, one[kCGWindowLayer as String] as? Int == 0,
            let bounds = one[kCGWindowBounds as String] as? NSDictionary,
            let its = CGRect(dictionaryRepresentation: bounds as CFDictionary),
            abs(its.minX - place.minX) < 2, abs(its.minY - place.minY) < 2,
            abs(its.width - place.width) < 2, abs(its.height - place.height) < 2
        else { return nil }
        return one[kCGWindowNumber as String] as? CGWindowID
    }
}

@MainActor func picture(_ path: String) async throws -> String {
    guard CGPreflightScreenCaptureAccess() else {
        throw Failure(text: "Screen Recording isn't allowed for MoonVane App Control.")
    }
    let app = try target(path)
    guard let place = try frame(window(app)) else { throw Failure(text: "The app's window is nowhere.") }
    // The window whose parts are told is the app's front one, and is known here only by where it is.
    let pid = app.processIdentifier
    let numbers = windowNumbers(pid, at: place, .optionOnScreenOnly) + windowNumbers(pid, at: place, .optionAll)
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
    guard let number = numbers.first, let one = content.windows.first(where: { $0.windowID == number }) else {
        throw Failure(text: "The app's window can't be pictured.")
    }
    let filter = SCContentFilter(desktopIndependentWindow: one)
    let config = SCStreamConfiguration()
    // What Claude sees of a wider picture is no better.
    let scale = min(CGFloat(filter.pointPixelScale), 1280 / max(filter.contentRect.width, 1))
    config.width = Int(filter.contentRect.width * scale)
    config.height = Int(filter.contentRect.height * scale)
    config.showsCursor = false
    // A tip or a menu over the window would otherwise make the picture larger, and the window in it smaller.
    if #available(macOS 14.2, *) { config.includeChildWindows = false }
    let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else {
        throw Failure(text: "The picture couldn't be made.")
    }
    return png.base64EncodedString()
}

// MARK: What it does

/// The part that a look told as `on`, if it still has that name: the app can have changed since.
func part(_ path: String, _ look: Int, _ on: Int, _ name: String) throws -> AXUIElement {
    _ = try target(path)
    guard let it = told[look], it.path == path else { throw Failure(text: "That was too long ago. Look at the app again.") }
    guard it.parts.indices.contains(on) else { throw Failure(text: "[\(on)] isn't in the app.") }
    let e = it.parts[on]
    guard text(e, kAXRoleAttribute) != nil else { throw Failure(text: "[\(on)] is no longer in the app.") }
    let now = label(e)
    guard now == name else { throw Failure(text: now.isEmpty ? "Part \(on) has no name now." : "Part \(on) is called \"\(now)\" now.") }
    return e
}

func did(_ code: AXError, _ what: String) throws {
    // The app took it and hasn't answered, such as one that opens a dialog on a click.
    if code == .cannotComplete {
        throw Failure(text: "The app didn't answer. The \(what) may have been done, so look before you do it again.")
    }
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
    if (value(e)?.count ?? 0) > mostLetters {
        throw Failure(text: "It holds more than you were told, and all of it would be replaced. Type in it instead.")
    }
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

/// Refuses keys that could go into a password: also when the app doesn't say where they go and one is being asked for.
func checkFocus(_ app: NSRunningApplication) throws {
    guard AXIsProcessTrusted() else { throw notTrusted }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    var focus: CFTypeRef?
    let code = AXUIElementCopyAttributeValue(root, kAXFocusedUIElementAttribute as CFString, &focus)
    let secret: Bool
    if code == .success, let focus, CFGetTypeID(focus) == AXUIElementGetTypeID() {
        secret = isSecret(focus as! AXUIElement)
    } else if code == .noValue || code == .attributeUnsupported {
        secret = IsSecureEventInputEnabled()
    } else {
        throw Failure(text: "The app doesn't say where the keys would go, so none were pressed.")
    }
    if secret { throw Failure(text: "A password is being asked for, which only you type.") }
}

/// Keys go to the app alone, whatever is in front.
func key(_ path: String, _ code: CGKeyCode, _ flags: CGEventFlags, _ typed: String? = nil) throws {
    let app = try target(path)
    try checkFocus(app)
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
        if letter.isNewline { try key(path, 36, []) } else { try key(path, 0, [], String(letter)) }
        try await Task.sleep(for: .milliseconds(20))
    }
}

// MARK: The requests

struct Request: Decodable {
    let ask: Int
    let `do`: String
    let what: String?
    let path: String?
    let look: Int?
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
    let one = { try part(path(), given(r.look, "look"), given(r.on, "on"), given(r.name, "name")) }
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

/// One line: other line ends than `\n`, which JSON leaves as they are, would cut it in two for who reads it.
func line(_ json: Data) -> Data {
    let escaped = [("\u{85}", "\\u0085"), ("\u{2028}", "\\u2028"), ("\u{2029}", "\\u2029")]
        .reduce(String(decoding: json, as: UTF8.self)) { $0.replacingOccurrences(of: $1.0, with: $1.1) }
    return Data((escaped + "\n").utf8)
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
    for try await asked in handle.bytes.lines {
        let request = try JSONDecoder().decode(Request.self, from: Data(asked.utf8))
        var said: Data
        do { said = try await answer(request) } catch {
            said = try JSONEncoder().encode(Refusal(ask: request.ask, error: words(error)))
        }
        try handle.write(contentsOf: line(said))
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
