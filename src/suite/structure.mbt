///|
/// Character offsets come from the original parser. Deletions operate on
/// source slices so numeric lexemes and escape sequences remain unchanged.
fn collect_ranges(
  node : @check.Node,
  cs : Array[Char],
  ranges : Array[(Int32, Int32)],
  locked : Map[Int32, Bool],
  strings~ : Bool = false,
) -> Int32 {
  let start = node.pos.offset
  // A mismatching container must keep its entire original value.
  let out = if locked.contains(start) { [] } else { ranges }
  match node.value {
    VObj(ms) => {
      let mut end = start + 1
      for i, m in ms {
        let prior = end
        end = collect_ranges(m.value, cs, out, locked, strings~)
        if i + 1 < ms.length() {
          out.push((m.key_pos.offset, ms[i + 1].key_pos.offset))
        } else if i > 0 {
          out.push((prior, end))
        } else {
          out.push((m.key_pos.offset, end))
        }
      }
      while end < cs.length() && cs[end] != '}' {
        end += 1
      }
      end + 1
    }
    VArr(xs) => {
      let mut end = start + 1
      for i, x in xs {
        let prior = end
        end = collect_ranges(x, cs, out, locked, strings~)
        // Removing only the final element preserves indices of retained items.
        if i + 1 == xs.length() {
          out.push((prior, end))
        }
      }
      while end < cs.length() && cs[end] != ']' {
        end += 1
      }
      end + 1
    }
    VStr(_) => {
      let mut i = start + 1
      while i < cs.length() {
        if cs[i] == '"' {
          if strings && i > start + 2 {
            out.push((start + 1, i))
          }
          return i + 1
        }
        let begin = i
        if cs[i] == '\\' {
          if cs[i + 1] == 'u' {
            // A valid UTF-16 surrogate pair is one character.
            let high = (cs[i + 2] == 'D' || cs[i + 2] == 'd') &&
              "89aAbB".contains(cs[i + 3].to_string())
            i += 6
            if high &&
              i + 5 < cs.length() &&
              cs[i] == '\\' &&
              cs[i + 1] == 'u' &&
              (cs[i + 2] == 'd' || cs[i + 2] == 'D') &&
              "cCdDeEfF".contains(cs[i + 3].to_string()) {
              i += 6
            }
          } else {
            i += 2
          }
        } else {
          i += 1
        }
        if strings {
          out.push((begin, i))
        }
      }
      i
    }
    VNum(_, raw) => start + raw.length()
    VNull => start + 4
    VBool(flag) => if flag { start + 4 } else { start + 5 }
  }
}

///|
/// Delete larger spans first. Reparse after every accepted edit and bound
/// candidate evaluations so a large irrelevant object cannot monopolize a run.
fn reduce_structure(
  source : String,
  accepts : (String) -> Bool,
  protected_offsets : (String) -> Map[Int32, Bool],
) -> String {
  let mut text = source
  let mut budget = 96
  while budget > 0 {
    let doc = match @check.parse_json_document(text) {
      Ok(d) => d
      Err(_) => break
    }
    let cs = text.to_array()
    let ranges : Array[(Int32, Int32)] = []
    ignore(collect_ranges(doc.node, cs, ranges, protected_offsets(text)))
    ranges.sort_by(fn(a, b) { (b.1 - b.0).compare(a.1 - a.0) })
    let mut changed = false
    for r in ranges {
      if budget == 0 {
        break
      }
      budget -= 1
      let trial = String::from_array(cs[0:r.0]) + String::from_array(cs[r.1:])
      if accepts(trial) {
        text = trial
        changed = true
        break
      }
    }
    if !changed {
      break
    }
  }
  text
}
