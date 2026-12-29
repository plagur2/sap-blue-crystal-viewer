import Foundation

enum SapTCode: String, CaseIterable {
    case easyAccess = "SESSION_MANAGER"
    case se24 = "SE24"
    case se11 = "SE11"
    case se16n = "SE16N"
    case se38 = "SE38"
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
    let rollname: String
    let datatype: String
    let length: Int
}

struct DdicObject: Identifiable {
    var id: String { name }
    let name: String
    let kind: String // TABL, STRU, DTEL, DOMA, TTYP, DDLS
    let description: String
    let deliveryClass: String
    let fields: [DdicField]
    let domain: String
    let datatype: String
    let length: Int
    let fixedValues: [(value: String, desc: String)]
    let ddl: String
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

struct AbapExecResult {
    let ok: Bool
    let durationMs: Double
    let returning: String?
    let locals: [String: String]
    let writeOutput: [String]
    let sqlTrace: [String]
    let sySubrc: Int
    let syDbcnt: Int
    let error: String?
}

struct SapRepositoryModel {
    var oo: [String: AbapObject] = [:]
    var ddic: [String: DdicObject] = [:]
    var fileMap: [String: String] = [:]
    var sandboxSeedJson: String? = nil
}
