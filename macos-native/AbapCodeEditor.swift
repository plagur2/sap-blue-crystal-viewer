import Cocoa
import SwiftUI

final class SapAbapTextView: NSTextView {
    var onDoubleClickSymbol: ((String, String) -> Void)?

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 && (!isEditable || event.modifierFlags.contains(.command)) {
            let pt = convert(event.locationInWindow, from: nil)
            let idx = characterIndexForInsertion(at: pt)
            let ns = string as NSString
            if idx < ns.length {
                let isIdent: (unichar) -> Bool = { c in
                    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 95 || c == 47 || c == 126 || c == 60 || c == 62
                }
                var start = idx
                var end = idx
                while start > 0 && isIdent(ns.character(at: start - 1)) { start -= 1 }
                while end < ns.length && isIdent(ns.character(at: end)) { end += 1 }
                if end > start {
                    let sym = ns.substring(with: NSRange(location: start, length: end - start))
                    // Check for preceding `CLASS=>` or `var->` qualifier
                    var qual = ""
                    if start >= 2 {
                        let sep = ns.substring(with: NSRange(location: start - 2, length: 2))
                        if sep == "=>" || sep == "->" {
                            var qStart = start - 2
                            while qStart > 0 && isIdent(ns.character(at: qStart - 1)) { qStart -= 1 }
                            if qStart < start - 2 {
                                qual = ns.substring(with: NSRange(location: qStart, length: (start - 2) - qStart))
                            }
                        }
                    }
                    onDoubleClickSymbol?(sym, qual)
                    return
                }
            }
        }
        super.mouseDown(with: event)
    }
}

/// Native macOS NSTextView with live SAP Blue Crystal (Light & Dark) ABAP syntax highlighting.
struct NativeAbapEditor: NSViewRepresentable {
    @Binding var text: String
    var isEditable: Bool
    var isDarkMode: Bool = false
    var jumpToLine: Int? = nil
    var jumpTick: Int = 0
    var onDoubleClickSymbol: ((String, String) -> Void)? = nil

    static let keywords: Set<String> = [
        "CLASS","ENDCLASS","INTERFACE","ENDINTERFACE","DEFINITION","IMPLEMENTATION","PUBLIC","PROTECTED","PRIVATE",
        "SECTION","FINAL","CREATE","INHERITING","FROM","INTERFACES","METHODS","CLASS-METHODS","METHOD","ENDMETHOD",
        "DATA","CLASS-DATA","CONSTANTS","TYPES","FIELD-SYMBOLS","IMPORTING","EXPORTING","CHANGING","RETURNING",
        "RAISING","VALUE","REFERENCE","TYPE","REF","TO","LIKE","OPTIONAL","DEFAULT","READ-ONLY","REDEFINITION",
        "FOR","TESTING","IF","ELSEIF","ELSE","ENDIF","CASE","WHEN","OTHERS","ENDCASE","LOOP","AT","INTO","ENDLOOP",
        "WHILE","ENDWHILE","DO","TIMES","ENDDO","TRY","CATCH","CLEANUP","ENDTRY","RAISE","EXCEPTION","NEW","RETURN",
        "CONTINUE","EXIT","CLEAR","APPEND","INSERT","TABLE","MODIFY","DELETE","SELECT","SINGLE","WHERE","AND","OR",
        "NOT","IN","IS","INITIAL","BOUND","SUPPLIED","ORDER","BY","DESCENDING","ASCENDING","APPENDING","ALL","ENTRIES",
        "CALL","FUNCTION","BADI","GET","TIME","STAMP","FIELD","MESSAGE","AUTHORITY-CHECK","OBJECT","ID","DUMMY",
        "SPLIT","READ","REPORT","SORT","COND","SWITCH","CONV","CORRESPONDING","REDUCE","INIT","NEXT","BASE","LINES",
        "OF","WITH","EMPTY","KEY","HASHED","SORTED","STANDARD","UNIQUE","RANGE","SUPER","ME","SY-SUBRC","SY-DBCNT",
        "SY-UNAME","SY-SYSID","SY-DATUM","SY-UZEIT","ABAP_TRUE","ABAP_FALSE","WRITE","ULINE","SKIP","PARAMETERS"
    ]

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = true
        scroll.autohidesScrollers = true
        scroll.borderType = .bezelBorder

        let tv = SapAbapTextView()
        tv.onDoubleClickSymbol = onDoubleClickSymbol
        tv.isEditable = isEditable
        tv.isSelectable = true
        tv.isRichText = false
        tv.allowsUndo = true
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.isAutomaticTextReplacementEnabled = false
        tv.isAutomaticSpellingCorrectionEnabled = false
        tv.font = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        tv.textContainerInset = NSSize(width: 8, height: 8)
        tv.isHorizontallyResizable = true
        tv.textContainer?.widthTracksTextView = false
        tv.textContainer?.containerSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        tv.delegate = context.coordinator

        scroll.documentView = tv
        applyThemeAndHighlighting(to: tv, source: text)
        return scroll
    }

    func updateNSView(_ nsView: NSScrollView, context: Context) {
        guard let tv = nsView.documentView as? SapAbapTextView else { return }
        tv.onDoubleClickSymbol = onDoubleClickSymbol
        context.coordinator.parent = self
        let needsThemeRefresh = context.coordinator.lastDarkMode != isDarkMode
        context.coordinator.lastDarkMode = isDarkMode
        tv.isEditable = isEditable
        if tv.string != text || needsThemeRefresh {
            let sel = tv.selectedRange()
            applyThemeAndHighlighting(to: tv, source: text)
            let clamped = NSRange(location: min(sel.location, (text as NSString).length), length: 0)
            tv.setSelectedRange(clamped)
        }
        if let targetLine = jumpToLine, targetLine > 0, context.coordinator.lastJumpTick != jumpTick {
            context.coordinator.lastJumpTick = jumpTick
            scrollAndSelectLine(targetLine, in: tv)
        }
    }

    private func scrollAndSelectLine(_ targetLine: Int, in tv: NSTextView) {
        let ns = tv.string as NSString
        var pos = 0
        var curLine = 1
        while pos < ns.length && curLine < targetLine {
            let r = ns.lineRange(for: NSRange(location: pos, length: 0))
            pos = NSMaxRange(r)
            curLine += 1
        }
        if pos <= ns.length {
            let lineRange = ns.lineRange(for: NSRange(location: min(pos, max(0, ns.length - 1)), length: 0))
            tv.setSelectedRange(lineRange)
            tv.scrollRangeToVisible(lineRange)
            tv.showFindIndicator(for: lineRange)
        }
    }

    private func applyThemeAndHighlighting(to tv: NSTextView, source: String) {
        if isDarkMode {
            tv.backgroundColor = isEditable
                ? NSColor(red: 0.085, green: 0.125, blue: 0.175, alpha: 1.0)
                : NSColor(red: 0.070, green: 0.105, blue: 0.150, alpha: 1.0)
            tv.insertionPointColor = NSColor.white
        } else {
            tv.backgroundColor = isEditable
                ? NSColor.white
                : NSColor(red: 0.978, green: 0.988, blue: 0.998, alpha: 1.0)
            tv.insertionPointColor = NSColor.black
        }

        let storage = tv.textStorage!
        let fullRange = NSRange(location: 0, length: (source as NSString).length)
        let attr = NSMutableAttributedString(string: source)
        let baseFont = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        let boldFont = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .bold)

        let baseColor = isDarkMode
            ? NSColor(red: 0.90, green: 0.94, blue: 0.98, alpha: 1.0)
            : NSColor(red: 0.08, green: 0.13, blue: 0.18, alpha: 1.0)
        let kwColor = isDarkMode
            ? NSColor(red: 0.42, green: 0.74, blue: 1.0, alpha: 1.0)
            : NSColor(red: 0.0, green: 0.0, blue: 0.78, alpha: 1.0)
        let strColor = isDarkMode
            ? NSColor(red: 0.45, green: 0.85, blue: 0.52, alpha: 1.0)
            : NSColor(red: 0.0, green: 0.48, blue: 0.0, alpha: 1.0)
        let cmtColor = isDarkMode
            ? NSColor(red: 0.52, green: 0.62, blue: 0.72, alpha: 1.0)
            : NSColor(red: 0.40, green: 0.49, blue: 0.57, alpha: 1.0)
        let numColor = isDarkMode
            ? NSColor(red: 0.95, green: 0.66, blue: 0.36, alpha: 1.0)
            : NSColor(red: 0.64, green: 0.08, blue: 0.08, alpha: 1.0)

        attr.addAttributes([.font: baseFont, .foregroundColor: baseColor], range: fullRange)

        let ns = source as NSString
        var pos = 0
        let total = ns.length
        let wordRx = try? NSRegularExpression(pattern: #"\b[A-Za-z_][A-Za-z0-9_-]*\b"#, options: [])
        let numRx = try? NSRegularExpression(pattern: #"\b\d+\b"#, options: [])
        let strRx = try? NSRegularExpression(pattern: #"'(?:''|[^'])*'|\|(?:\\.|[^|])*\|"#, options: [])

        while pos < total {
            let lineRange = ns.lineRange(for: NSRange(location: pos, length: 0))
            let lineStr = ns.substring(with: lineRange)
            let trimmed = lineStr.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("*") || trimmed.hasPrefix("\"") {
                attr.addAttribute(.foregroundColor, value: cmtColor, range: lineRange)
            } else {
                var codeLen = (lineStr as NSString).length
                var inSq = false, inPipe = false
                for (idx, ch) in lineStr.enumerated() {
                    if ch == "'" && !inPipe { inSq.toggle() }
                    else if ch == "|" && !inSq { inPipe.toggle() }
                    else if ch == "\"" && !inSq && !inPipe { codeLen = idx; break }
                }
                let codeRange = NSRange(location: lineRange.location, length: codeLen)
                if codeLen < lineRange.length {
                    let cmtRange = NSRange(location: lineRange.location + codeLen, length: lineRange.length - codeLen)
                    attr.addAttribute(.foregroundColor, value: cmtColor, range: cmtRange)
                }
                if let mList = wordRx?.matches(in: source, range: codeRange) {
                    for m in mList {
                        let w = ns.substring(with: m.range).uppercased()
                        if Self.keywords.contains(w) {
                            attr.addAttributes([.foregroundColor: kwColor, .font: boldFont], range: m.range)
                        }
                    }
                }
                if let nList = numRx?.matches(in: source, range: codeRange) {
                    for m in nList { attr.addAttribute(.foregroundColor, value: numColor, range: m.range) }
                }
                if let sList = strRx?.matches(in: source, range: codeRange) {
                    for m in sList { attr.addAttribute(.foregroundColor, value: strColor, range: m.range) }
                }
            }
            pos = NSMaxRange(lineRange)
        }

        storage.setAttributedString(attr)
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: NativeAbapEditor
        var lastDarkMode: Bool
        var lastJumpTick: Int = -1
        init(_ parent: NativeAbapEditor) {
            self.parent = parent
            self.lastDarkMode = parent.isDarkMode
        }
        func textDidChange(_ notification: Notification) {
            guard let tv = notification.object as? NSTextView else { return }
            let newStr = tv.string
            if parent.text != newStr {
                parent.text = newStr
                let sel = tv.selectedRange()
                parent.applyThemeAndHighlighting(to: tv, source: newStr)
                tv.setSelectedRange(sel)
            }
        }
    }
}
