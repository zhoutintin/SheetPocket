use unicode_normalization::UnicodeNormalization;

/// Normalize one Unicode scalar in the same way for indexed text and queries.
/// NFKC gives full-width/half-width and compatibility equivalence; lowercase
/// makes ASCII and most alphabetic scripts case-insensitive.
pub fn normalize_char(c: char) -> String {
    let mut out = String::new();
    for normalized in c.nfkc() {
        for lower in normalized.to_lowercase() {
            out.push(lower);
        }
    }
    out
}

/// Normalize a whole string. Kept deliberately simple and locale-independent.
pub fn normalize_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        out.push_str(&normalize_char(c));
    }
    out
}

/// Returns the normalized text plus, for every normalized Unicode scalar, the
/// byte range it came from in the original string. The map is only needed for
/// the few documents that become search hits, not for the whole index.
pub fn normalize_with_origins(text: &str) -> (String, Vec<(usize, usize)>) {
    let mut norm = String::with_capacity(text.len());
    let mut origins = Vec::with_capacity(text.chars().count());
    for (start, c) in text.char_indices() {
        let end = start + c.len_utf8();
        for normalized in c.nfkc() {
            for lower in normalized.to_lowercase() {
                norm.push(lower);
                origins.push((start, end));
            }
        }
    }
    (norm, origins)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_width_and_case() {
        assert_eq!(normalize_text("ＡＢＣ　报表"), "abc 报表");
        assert_eq!(normalize_text("Straße"), "straße");
        assert_eq!(normalize_text("报表"), "报表");
    }

    #[test]
    fn maps_original_spans() {
        let raw = "前缀 ＡＢＣ 后缀";
        let (norm, origins) = normalize_with_origins(raw);
        let byte_idx = norm.find("abc").unwrap();
        let char_idx = norm[..byte_idx].chars().count();
        let start = origins[char_idx].0;
        let end = origins[char_idx + 2].1;
        assert_eq!(&raw[start..end], "ＡＢＣ");
    }
}
