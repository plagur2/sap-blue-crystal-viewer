import Foundation

enum SapTCode: String, CaseIterable {
    case easyAccess = "SESSION_MANAGER"
    case se24 = "SE24"
    case se11 = "SE11"
    case se16n = "SE16N"
    case se38 = "SE38"
    case se37 = "SE37"
    case se91 = "SE91"
    case se18 = "SE18"
    case se09 = "SE09"
    case se80 = "SE80"
}

struct AbapParam: Identifiable, Hashable {
    var id: String { "\(kind)_\(name)" }
    let name: String
    let kind: String // IMPORTING, EXPORTING, CHANGING, RETURNING
    let typing: String
    let typeName: String
    let optional: Bool
}

struct AbapAttribute: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let level: String
    let visibility: String
    let typeName: String
    let initialValue: String
}

struct AbapMethod: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let level: String
    let visibility: String
    let description: String
    let parameters: [AbapParam]
    let exceptions: [String]
    var code: String
}

struct WhereUsedHit: Identifiable, Hashable {
    var id: String { "\(className)_\(methodName)_\(line)" }
    let className: String
    let methodName: String
    let line: Int
    let snippet: String
}

struct AbapObject: Identifiable {
    var id: String { name }
    let name: String
    let kind: String // CLAS, INTF, PROG
    let folder: String
    let description: String
    let superclass: String
    let interfaces: [String]
    let attributes: [AbapAttribute]
    var methods: [AbapMethod]
    var fullSource: String
    let filePath: String
}

struct DdicField: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let isKey: Bool
    let notNull: Bool
    let rollname: String
    let compType: String // E=Data Element, S=Structure, T=Table Type, ""=Built-in
    let datatype: String
    let length: Int
    let description: String
}

struct DdicFixedValue: Identifiable, Hashable {
    var id: String { "\(low)_\(high)_\(desc)" }
    let low: String
    let high: String
    let desc: String
}

struct DdicIndex: Identifiable, Hashable {
    var id: String { name }
    let name: String
    let description: String
    let fields: [String]
}

struct DdicObject: Identifiable {
    var id: String { name }
    let name: String
    let kind: String // TABL, STRU, DTEL, DOMA, TTYP, DDLS
    let description: String
    let deliveryClass: String
    var fields: [DdicField]
    let domain: String
    var datatype: String
    var length: Int
    var decimals: Int
    var outputLen: Int
    let lowercase: Bool
    let signFlag: Bool
    let valueTable: String
    let fixedValues: [DdicFixedValue]
    // Data Element labels
    let scrTextS: String
    let scrTextM: String
    let scrTextL: String
    let repText: String
    let scrLen1: String
    let scrLen2: String
    let scrLen3: String
    let headLen: String
    let refKind: String
    // Table Type metadata
    let rowType: String
    let rowKind: String
    let accessMode: String
    let keyDef: String
    let keyKind: String
    // Table technical settings & indexes
    let tabArt: String
    let tabKat: String
    let bufAllow: String
    let exClass: String
    let indexes: [DdicIndex]
    let ddl: String
    let rawXml: String
    let filePath: String
}

struct GitHubRepoItem: Identifiable, Hashable {
    var id: String { fullName }
    let fullName: String
    let owner: String
    let repo: String
    let defaultBranch: String
    let isLocal: Bool
}

struct SqlQueryResult {
    let columns: [String]
    let rows: [[String: String]]
    let message: String
    let error: String?
}

struct AbapExecStep: Identifiable {
    let id: Int
    let line: Int
    let statement: String
    let sySubrc: Int
    let syTabix: Int
    let locals: [String: String]
}

struct AbapExecResult {
    let ok: Bool
    let durationMs: Double
    let returning: String?
    let locals: [String: String]
    let tables: [String: [[String: String]]]
    let writeOutput: [String]
    let sqlTrace: [String]
    let trace: [AbapExecStep]
    let sySubrc: Int
    let syDbcnt: Int
    let error: String?
}

struct FunctionModule: Identifiable {
    var id: String { name }
    let name: String
    let functionGroup: String
    let description: String
    let parameters: [AbapParam]
    let exceptions: [String]
    var code: String
    let filePath: String
}

struct SapMessage: Identifiable, Hashable {
    var id: String { number }
    let number: String
    let text: String
}

struct MessageClass: Identifiable {
    var id: String { name }
    let name: String
    let description: String
    let messages: [SapMessage]
    let filePath: String
}

struct BadiEntry: Identifiable, Hashable {
    var id: String { "\(kind)_\(name)" }
    let name: String
    let kind: String // DEF | IMP
    let interfaceName: String
    let implClass: String
    let description: String
    let filePath: String
}

struct SapRepositoryModel {
    var oo: [String: AbapObject] = [:]
    var ddic: [String: DdicObject] = [:]
    var functions: [String: FunctionModule] = [:]
    var messages: [String: MessageClass] = [:]
    var badis: [BadiEntry] = []
    var fileMap: [String: String] = [:]
    var sandboxSeedJson: String? = nil
}
