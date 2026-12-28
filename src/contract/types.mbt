// src/contract —— 契约的数据模型与 .pcontract 解析。
//
// Field 的数值边界见 DESIGN.md 0.2.0 增补。

///|
/// 字段的 JSON 类型约束。
#derive(Debug, Eq)
pub(all) enum FieldType {
  TString
  TNumber
  TBool
  TArray
  TObject
  TNull
  TAny
}

///|
pub fn FieldType::parse(text : String) -> FieldType? {
  match text {
    "string" => Some(TString)
    "number" => Some(TNumber)
    "bool" => Some(TBool)
    "array" => Some(TArray)
    "object" => Some(TObject)
    "null" => Some(TNull)
    "any" => Some(TAny)
    _ => None
  }
}

///|
pub fn FieldType::label(self : FieldType) -> String {
  match self {
    TString => "string"
    TNumber => "number"
    TBool => "bool"
    TArray => "array"
    TObject => "object"
    TNull => "null"
    TAny => "any"
  }
}

///|
/// 所有可选约束（minlen / maxlen / enum / ...）在 check 阶段报错时，
/// 位置取自「输出 JSON 里该值出现的字符位置」，所以 Contract 结构里不带位置信息。
#derive(Debug, Eq)
pub(all) struct Field {
  name : String
  ty : FieldType
  required : Bool
  default : String?
  enumvals : Array[String]?
  minimum : Double?
  maximum : Double?
  minlen : Int32?
  maxlen : Int32?
  pattern : String?
  banned : Array[String]?
}

///|
pub fn Field::new(name : String, ty : FieldType, required : Bool) -> Field {
  {
    name,
    ty,
    required,
    default: None,
    enumvals: None,
    minimum: None,
    maximum: None,
    minlen: None,
    maxlen: None,
    pattern: None,
    banned: None,
  }
}

///|
/// 契约顶层 `banned` / `pattern` 指令的落点：
/// 一个名字为 "*" 的伪字段（ty = any, required = false）。
/// check 阶段对 R2–R5 跳过 "*"，R6/R7 把它当全局默认值用。
/// DESIGN §2 的 Contract 里没有顶层字段，这是最小改动方案（已在 PROGRESS.md 标注待批）。
pub fn wildcard_name() -> String {
  "*"
}

///|
/// 语义判定桩。第一版 `semantic` 里的条目恒为 Skipped。
#derive(Debug, Eq)
pub(all) enum SemanticStatus {
  Skipped
}

///|
#derive(Debug, Eq)
pub(all) struct SemanticStub {
  name : String
  args : Array[String]
  status : SemanticStatus
}

///|
pub fn SemanticStub::new(name : String, args : Array[String]) -> SemanticStub {
  { name, args, status: SemanticStatus::Skipped, }
}

///|
#derive(Debug, Eq)
pub(all) struct Contract {
  version : String
  fields : Array[Field]
  snapshot : String?
  semantic : Array[SemanticStub]
  conditions : Array[Condition]
}

///|
/// All predicates use declared scalar fields. Conditions constrain presence
/// and never synthesize or remove a business value.
#derive(Debug, Eq)
pub(all) struct Condition {
  all : Bool
  predicates : Array[(String, String, FieldType)]
  require : Bool
  targets : Array[String]
}

///|
/// 回归样本。DESIGN §3 的签名里用到它，但 §2 没定义 —— 这里补最小定义（已在 PROGRESS.md 标注待批）。
#derive(Debug, Eq)
pub(all) struct Sample {
  id : String
  text : String
}

///|
pub fn Sample::new(id : String, text : String) -> Sample {
  { id, text, }
}
