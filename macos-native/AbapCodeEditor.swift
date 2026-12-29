import Cocoa
import SwiftUI

/// Native macOS NSTextView with live SAP Blue Crystal ABAP syntax highlighting (zero WebView/JS).
struct NativeAbapEditor: NSViewRepresentable {
    @Binding var text: String
    var isEditable: Bool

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

        let tv = NSTextView()
        tv.isEditable = isEditable
        tv.isSelectable = true
        tv.isRichText = false
        tv.allowsUndo = true
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.isAutomaticTextReplacementEnabled = false
        tv.isAutomaticSpellingCorrectionEnabled = false
        tv.font = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        tv.backgroundColor = NSColor.white
        tv.textContainerInset = NSSize(width: 8, height: 8)
        tv.isHorizontallyResizable = true
        tv.textContainer?.widthTracksTextView = false
        tv.textContainer?.containerSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        tv.delegate = context.coordinator

        scroll.documentView = tv
        applyHighlighting(to: tv, source: text)
        return scroll
    }

    func updateNSView(_ nsView: NSScrollView, context: Context) {
        guard let tv = nsView.documentView as? NSTextView else { return }
        tv.isEditable = isEditable
        tv.backgroundColor = isEditable ? NSColor.white : NSColor(red: 0.975, green: 0.985, blue: 0.996, alpha: 1.0)
        if tv.string != text {
            let sel = tv.selectedRange()
            applyHighlighting(to: tv, source: text)
            let clamped = NSRange(location: min(sel.location, (text as NSString).length), length: 0)
            tv.setSelectedRange(clamped)
        }
    }

    private func applyHighlighting(to tv: NSTextView, source: String) {
        let storage = tv.textStorage!
        let fullRange = NSRange(location: 0, length: (source as NSString).length)
        let attr = NSMutableAttributedString(string: source)
        let baseFont = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .regular)
        let boldFont = NSFont.monospacedSystemFont(ofSize: 12.5, weight: .bold)
        let kwColor = NSColor(red: 0.0, green: 0.0, blue: 0.80, alpha: 1.0)
        let strColor = NSColor(red: 0.0, green: 0.50, blue: 0.0, alpha: 1.0)
        let cmtColor = NSColor(red: 0.42, green: 0.50, blue: 0.57, alpha: 1.0)
        let numColor = NSColor(red: 0.64, green: 0.08, blue: 0.08, alpha: 1.0)

        attr.addAttributes([.font: baseFont, .foregroundColor: NSColor(red: 0.11, green: 0.16, blue: 0.22, alpha: 1.0)], range: fullRange)

        // Highlight tokens per line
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
                // Find inline comment start outside quotes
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
        init(_ parent: NativeAbapEditor) { self.parent = parent }
        func textDidChange(_ notification: Notification) {
            guard let tv = notification.object as? NSTextView else { return }
            let newStr = tv.string
            if parent.text != newStr {
                parent.text = newStr
                let sel = tv.selectedRange()
                parent.applyHighlighting(to: tv, source: newStr)
                tv.setSelectedRange(sel)
            }
        }
    }
}
