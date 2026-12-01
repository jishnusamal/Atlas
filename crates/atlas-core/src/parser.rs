//! TypeScript symbol extraction using Tree-sitter.
//!
//! Tree-sitter provides syntax structure, not complete TypeScript semantic
//! understanding. Extraction is deliberately syntactic: each supported node
//! category maps to one [`SymbolKind`], and metadata (name, line range,
//! parent/container, export status) is derived from the concrete syntax tree.

use std::path::Path;

use log::{debug, info, warn};
use tree_sitter::{Language, Node, Parser};
use tree_sitter_typescript::{LANGUAGE_TSX, LANGUAGE_TYPESCRIPT};

use crate::error::{AtlasError, Result};
use crate::graph::{EdgeKind, RawModuleEdge};
use crate::model::{Symbol, SymbolKind};

/// Node kinds that act as symbol containers (can enclose other symbols).
const CONTAINER_KINDS: &[&str] = &[
    "function_declaration",
    "class_declaration",
    "method_definition",
    "interface_declaration",
];

/// Node kinds that produce a [`Symbol`].
const SYMBOL_KINDS: &[(&str, SymbolKind)] = &[
    ("function_declaration", SymbolKind::Function),
    ("class_declaration", SymbolKind::Class),
    ("method_definition", SymbolKind::Method),
    ("interface_declaration", SymbolKind::Interface),
    ("type_alias_declaration", SymbolKind::TypeAlias),
    ("enum_declaration", SymbolKind::Enum),
    ("lexical_declaration", SymbolKind::Variable),
    ("var_declaration", SymbolKind::Variable),
    ("import_statement", SymbolKind::Import),
    ("export_statement", SymbolKind::Export),
];

/// Field names tried when resolving a declaration's name.
const NAME_FIELDS: &[&str] = &["name", "left", "right", "definition"];

/// Identifier-like node kinds that may hold a symbol name.
const IDENTIFIER_KINDS: &[&str] = &[
    "identifier",
    "type_identifier",
    "property_identifier",
    "shorthand_property_identifier",
];

/// Extracts symbols from a single source file.
///
/// `source` is the file contents (UTF-8). `file_path` is the path relative to
/// the repository root, used only to select the grammar (`.ts` vs `.tsx`) and
/// to tag each symbol.
///
/// Returns the extracted symbols plus a flag indicating whether the parse
/// succeeded. Tree-sitter recovers from syntax errors, so a non-`None` tree is
/// produced even for malformed input; a `None` tree only occurs on cancellation
/// or timeout.
pub struct SymbolExtractor {
    parser: Parser,
}

impl SymbolExtractor {
    pub fn new() -> Result<Self> {
        let mut parser = Parser::new();
        parser
            .set_language(&LANGUAGE_TYPESCRIPT.into())
            .map_err(|e| {
                AtlasError::io("tree-sitter language", std::io::Error::other(e.to_string()))
            })?;
        Ok(Self { parser })
    }

    /// Select the grammar for `file_path` and extract its symbols.
    pub fn extract(&mut self, source: &str, file_path: &str) -> (Vec<Symbol>, bool) {
        debug!(
            target: "atlas::parser",
            "extracting symbols from {} ({} bytes)",
            file_path,
            source.len()
        );
        let Some(language) = language_for_path(file_path) else {
            debug!(
                target: "atlas::parser",
                "no language for file {}",
                file_path
            );
            return (vec![], false);
        };
        if let Err(_e) = self.parser.set_language(&language) {
            // Unsupported language / version mismatch: no symbols, parse failed.
            warn!(
                target: "atlas::parser",
                "failed to set tree-sitter language for {}",
                file_path
            );
            return (vec![], false);
        }

        let tree = match self.parser.parse(source, None) {
            Some(tree) => tree,
            None => {
                warn!(
                    target: "atlas::parser",
                    "tree-sitter returned no tree for {}",
                    file_path
                );
                return (vec![], false);
            }
        };

        let mut symbols = Vec::new();
        let mut container_stack: Vec<(String, SymbolKind)> = Vec::new();
        Self::walk_node(
            tree.root_node(),
            source,
            file_path,
            &mut container_stack,
            &mut symbols,
        );
        info!(
            target: "atlas::parser",
            "extracted {} symbols from {}",
            symbols.len(),
            file_path
        );
        (symbols, true)
    }

    fn walk_node(
        node: Node,
        source: &str,
        file_path: &str,
        container_stack: &mut Vec<(String, SymbolKind)>,
        out: &mut Vec<Symbol>,
    ) {
        let kind = symbol_kind_for(node.kind());
        let pushed_container = if let Some(kind) = kind {
            if CONTAINER_KINDS.contains(&node.kind()) {
                let is_export = matches!(kind, SymbolKind::Export) || is_within_export(node);
                if let Some(symbol) =
                    build_symbol(node, source, file_path, kind, container_stack, is_export)
                {
                    let container_name = symbol.name.clone();
                    out.push(symbol);
                    container_stack.push((container_name, kind));
                    true
                } else {
                    false
                }
            } else {
                let is_export = matches!(kind, SymbolKind::Export) || is_within_export(node);
                if let Some(symbol) =
                    build_symbol(node, source, file_path, kind, container_stack, is_export)
                {
                    out.push(symbol);
                }
                false
            }
        } else {
            false
        };

        let mut cursor = node.walk();
        for child in node.named_children(&mut cursor) {
            Self::walk_node(child, source, file_path, container_stack, out);
        }

        if pushed_container {
            let _ = container_stack.pop();
        }
    }

    /// Extracts raw, unresolved module dependency edges from a single source file.
    ///
    /// Captures the module specifier string from `import_statement` and
    /// `export_from_clause` nodes. Returns one `RawModuleEdge` per import/re-export
    /// statement found. Tree-sitter recovers from syntax errors, so malformed input
    /// still yields edges where the specifier can be located.
    pub fn extract_module_edges(&mut self, source: &str, file_path: &str) -> Vec<RawModuleEdge> {
        debug!(
            target: "atlas::parser",
            "extracting module edges from {} ({} bytes)",
            file_path,
            source.len()
        );
        let Some(language) = language_for_path(file_path) else {
            return vec![];
        };
        if let Err(_e) = self.parser.set_language(&language) {
            return vec![];
        }
        let Some(tree) = self.parser.parse(source, None) else {
            return vec![];
        };

        let mut edges = Vec::new();
        let mut cursor = tree.root_node().walk();
        for child in tree.root_node().named_children(&mut cursor) {
            Self::collect_module_edges(child, source, file_path, &mut edges);
        }
        info!(
            target: "atlas::parser",
            "extracted {} module edges from {}",
            edges.len(),
            file_path
        );
        edges
    }

    fn collect_module_edges(
        node: Node,
        source: &str,
        file_path: &str,
        out: &mut Vec<RawModuleEdge>,
    ) {
        let is_module_statement = matches!(node.kind(), "import_statement" | "export_statement");
        if is_module_statement {
            // `export { foo };` without a `from` clause carries no module specifier,
            // so skip statements that do not reference another module.
            if let Some(specifier) = Self::find_module_specifier(node, source) {
                debug!(
                    target: "atlas::parser",
                    "module edge {} {} {}",
                    file_path,
                    node.kind(),
                    specifier
                );
                out.push(RawModuleEdge {
                    source_file: file_path.to_owned(),
                    specifier,
                    line: node.range().start_point.row + 1,
                    kind: match node.kind() {
                        "import_statement" => EdgeKind::Import,
                        "export_statement" => EdgeKind::ReExport,
                        _ => EdgeKind::Import,
                    },
                    symbol: None,
                });
            }
        }

        let mut cursor = node.walk();
        for child in node.named_children(&mut cursor) {
            Self::collect_module_edges(child, source, file_path, out);
        }
    }

    /// Finds the module specifier string literal anywhere in a statement's subtree.
    fn find_module_specifier(node: Node, source: &str) -> Option<String> {
        // Prefer the dedicated `source` / `module_specifier` field when present.
        for field in ["source", "module_specifier"] {
            if let Some(child) = node.child_by_field_name(field.as_bytes()) {
                return Self::string_literal_text(child, source);
            }
        }
        // Otherwise recursively search descendants for a string literal.
        Self::first_string_literal_descendant(node, source)
    }

    /// Returns the text of the first string-literal node in `node`'s subtree.
    fn first_string_literal_descendant(node: Node, source: &str) -> Option<String> {
        let mut cursor = node.walk();
        for child in node.children(&mut cursor) {
            if child.kind() == "string_literal" || child.kind() == "string" {
                if let Some(text) = Self::string_literal_text(child, source) {
                    return Some(text);
                }
            }
            if let Some(text) = Self::first_string_literal_descendant(child, source) {
                return Some(text);
            }
        }
        None
    }

    /// Returns the text of a string literal node without the surrounding quotes.
    fn string_literal_text(node: Node, source: &str) -> Option<String> {
        let text = non_empty_text(node, source)?;
        let trimmed = text.trim();
        if (trimmed.starts_with('\'') && trimmed.ends_with('\''))
            || (trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('`') && trimmed.ends_with('`'))
        {
            return Some(trimmed[1..trimmed.len() - 1].to_owned());
        }
        Some(trimmed.to_owned())
    }
}

/// Language for a file path: `.ts` uses the TypeScript grammar, `.tsx` uses
/// the TSX grammar. Other extensions return `None` (out of scope for v1).
pub fn language_for_path(file_path: &str) -> Option<Language> {
    match Path::new(file_path).extension().and_then(|e| e.to_str()) {
        Some("tsx") => Some(LANGUAGE_TSX.into()),
        Some("ts") => Some(LANGUAGE_TYPESCRIPT.into()),
        _ => None,
    }
}

fn symbol_kind_for(kind: &str) -> Option<SymbolKind> {
    SYMBOL_KINDS
        .iter()
        .find(|(k, _)| *k == kind)
        .map(|(_, sym)| *sym)
}

/// Whether `node` lies somewhere inside an `export_statement`/`export_clause`.
fn is_within_export(node: Node) -> bool {
    let mut current = node;
    while let Some(parent) = current.parent() {
        match parent.kind() {
            "export_statement" | "export_clause" => return true,
            _ => {}
        }
        current = parent;
    }
    false
}

fn build_symbol(
    node: Node,
    source: &str,
    file_path: &str,
    kind: SymbolKind,
    container_stack: &[(String, SymbolKind)],
    is_export: bool,
) -> Option<Symbol> {
    let name = symbol_name(node, source, kind)?;
    let range = node.range();
    let (parent_name, parent_kind) = container_stack.last().cloned().unwrap_or_default();
    Some(Symbol {
        name,
        kind,
        file_path: file_path.to_owned(),
        start_line: range.start_point.row + 1,
        end_line: range.end_point.row + 1,
        start_column: range.start_point.column,
        end_column: range.end_point.column,
        parent_name: Some(parent_name.clone()).filter(|s| !s.is_empty()),
        parent_kind: (!parent_name.is_empty()).then_some(parent_kind),
        is_export,
    })
}

fn symbol_name(node: Node, source: &str, kind: SymbolKind) -> Option<String> {
    match kind {
        SymbolKind::Import => import_name(node, source),
        SymbolKind::Export => export_name(node, source),
        _ => declaration_name(node, source),
    }
}

fn declaration_name(node: Node, source: &str) -> Option<String> {
    for field in NAME_FIELDS {
        if let Some(child) = node.child_by_field_name(field.as_bytes()) {
            if let Some(text) = non_empty_text(child, source) {
                return Some(text);
            }
        }
    }
    // `const x = 1;` / `var x = 1;` -> lexical_declaration/var_declaration ->
    // variable_declarator -> identifier.
    if matches!(node.kind(), "lexical_declaration" | "var_declaration") {
        for child in node.named_children(&mut node.walk()) {
            if child.kind() == "variable_declarator" {
                if let Some(text) = declaration_name(child, source) {
                    return Some(text);
                }
            }
        }
    }
    for child in node.named_children(&mut node.walk()) {
        if IDENTIFIER_KINDS.contains(&child.kind()) {
            if let Some(text) = non_empty_text(child, source) {
                return Some(text);
            }
        }
    }
    None
}

fn import_name(node: Node, source: &str) -> Option<String> {
    // `import { a } from 'mod'` / `import * as ns from 'mod'`
    for child in node.named_children(&mut node.walk()) {
        if child.kind() == "import_clause" {
            return import_clause_name(child, source);
        }
    }
    None
}

fn import_clause_name(node: Node, source: &str) -> Option<String> {
    for child in node.named_children(&mut node.walk()) {
        match child.kind() {
            "named_imports" => {
                for grand in child.named_children(&mut child.walk()) {
                    if grand.kind() == "import_specifier" {
                        if let Some(text) = import_binding_name(grand, source) {
                            return Some(text);
                        }
                    }
                }
            }
            "namespace_import" => {
                if let Some(text) = import_binding_name(child, source) {
                    return Some(text);
                }
            }
            _ => {}
        }
    }
    None
}

fn import_binding_name(node: Node, source: &str) -> Option<String> {
    for child in node.named_children(&mut node.walk()) {
        if IDENTIFIER_KINDS.contains(&child.kind()) {
            return non_empty_text(child, source);
        }
    }
    // Fallback: the whole specifier text (e.g. `a as b`).
    non_empty_text(node, source)
}

fn export_name(node: Node, source: &str) -> Option<String> {
    let mut specifiers: Vec<String> = Vec::new();
    for child in node.named_children(&mut node.walk()) {
        if child.kind() == "export_clause" {
            for grand in child.named_children(&mut child.walk()) {
                if grand.kind() == "export_specifier" {
                    if let Some(text) = export_specifier_name(grand, source) {
                        specifiers.push(text);
                    }
                }
            }
        }
    }
    if !specifiers.is_empty() {
        return Some(specifiers.join(", "));
    }
    // `export * from 'mod'` or `export default ...` without specifiers.
    for child in node.named_children(&mut node.walk()) {
        if child.kind() == "export_from_clause" {
            return Some("*".to_owned());
        }
    }
    if source_covers_keyword(node, source, "default") {
        return Some("default".to_owned());
    }
    None
}

fn export_specifier_name(node: Node, source: &str) -> Option<String> {
    // Prefer the exported (right-hand) name when an `as` alias is present.
    for child in node.named_children(&mut node.walk()) {
        if IDENTIFIER_KINDS.contains(&child.kind()) {
            return non_empty_text(child, source);
        }
    }
    non_empty_text(node, source)
}

fn source_covers_keyword(node: Node, source: &str, keyword: &str) -> bool {
    let bytes = source.as_bytes();
    let start = node.start_byte().min(bytes.len());
    let end = node.end_byte().min(bytes.len());
    if end <= start {
        return false;
    }
    let slice = &bytes[start..end];
    slice
        .windows(keyword.len())
        .any(|w| w == keyword.as_bytes())
}

fn non_empty_text(node: Node, source: &str) -> Option<String> {
    node.utf8_text(source.as_bytes())
        .ok()
        .filter(|t| !t.is_empty())
        .map(|t| t.to_owned())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn extract(source: &str, file_path: &str) -> Vec<Symbol> {
        let mut ext = SymbolExtractor::new().unwrap();
        let (symbols, _ok) = ext.extract(source, file_path);
        symbols
    }

    #[test]
    fn extracts_function_and_variable() {
        let symbols = extract(
            "export function add(a: number, b: number): number { return a + b; }\nconst pi = 3.14;\n",
            "app.ts",
        );
        let kinds: Vec<(String, SymbolKind, bool)> = symbols
            .iter()
            .map(|s| (s.name.clone(), s.kind, s.is_export))
            .collect();
        assert!(
            kinds
                .iter()
                .any(|(n, k, e)| n == "add" && *k == SymbolKind::Function && *e)
        );
        assert!(
            kinds
                .iter()
                .any(|(n, k, e)| n == "pi" && *k == SymbolKind::Variable && !*e)
        );
    }

    #[test]
    fn extracts_class_with_method() {
        let symbols = extract(
            "class Greeter {\n  greet(name: string) { return `hi ${name}`; }\n}\n",
            "app.ts",
        );
        let by_name: Vec<(&str, SymbolKind, Option<&str>)> = symbols
            .iter()
            .map(|s| (s.name.as_str(), s.kind, s.parent_name.as_deref()))
            .collect();
        assert!(
            by_name
                .iter()
                .any(|(n, k, p)| *n == "Greeter" && *k == SymbolKind::Class && p.is_none())
        );
        assert!(by_name.iter().any(|(n, k, p)| *n == "greet"
            && *k == SymbolKind::Method
            && p.as_deref() == Some("Greeter")));
    }

    #[test]
    fn extracts_interface_type_alias_enum() {
        let symbols = extract(
            "interface Widget { id: number; }\ntype Status = 'a' | 'b';\nenum Color { Red, Green }\n",
            "app.ts",
        );
        let names: Vec<&str> = symbols.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"Widget"));
        assert!(names.contains(&"Status"));
        assert!(names.contains(&"Color"));
    }

    #[test]
    fn extracts_imports_and_exports() {
        let symbols = extract(
            "import { foo } from './bar';\nimport * as ns from './baz';\nexport { foo, pi };\nexport default 1;\n",
            "app.ts",
        );
        let names: Vec<&str> = symbols.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"foo"));
        assert!(names.contains(&"ns"));
        assert!(names.contains(&"foo, pi"));
        assert!(names.contains(&"default"));
    }

    #[test]
    fn line_range_is_one_based() {
        let symbols = extract("const x = 1;\nfunction f() {}\n", "app.ts");
        let f = symbols.iter().find(|s| s.name == "f").unwrap();
        assert_eq!(f.start_line, 2);
        assert_eq!(f.end_line, 2);
        let x = symbols.iter().find(|s| s.name == "x").unwrap();
        assert_eq!(x.start_line, 1);
        assert_eq!(x.end_line, 1);
    }

    #[test]
    fn tsx_uses_jsx_grammar() {
        let symbols = extract("export const Button = () => <div />;\n", "app.tsx");
        assert!(
            symbols
                .iter()
                .any(|s| s.name == "Button" && s.kind == SymbolKind::Variable)
        );
    }

    #[test]
    fn malformed_source_does_not_panic() {
        let mut ext = SymbolExtractor::new().unwrap();
        // Deliberately broken syntax; tree-sitter should still produce a tree.
        let (_symbols, _ok) = ext.extract("function f( { return ;", "app.ts");
    }

    #[test]
    fn unknown_extension_yields_no_symbols() {
        let mut ext = SymbolExtractor::new().unwrap();
        let (symbols, _ok) = ext.extract("const x = 1;", "app.js");
        assert!(symbols.is_empty());
    }

    #[test]
    fn extracts_import_module_edges() {
        let mut ext = SymbolExtractor::new().unwrap();
        let edges = ext.extract_module_edges(
            "import { foo } from './bar';\nimport * as ns from './baz';\nimport defaultExport from './qux';\n",
            "app.ts",
        );
        let specifiers: Vec<&str> = edges.iter().map(|e| e.specifier.as_str()).collect();
        assert!(specifiers.contains(&"./bar"));
        assert!(specifiers.contains(&"./baz"));
        assert!(specifiers.contains(&"./qux"));
        assert!(
            edges
                .iter()
                .all(|e| e.kind == crate::graph::EdgeKind::Import)
        );
        assert!(edges.iter().all(|e| e.source_file == "app.ts"));
        assert_eq!(edges[0].line, 1);
        assert_eq!(edges[1].line, 2);
    }

    #[test]
    fn extracts_re_export_module_edges() {
        let mut ext = SymbolExtractor::new().unwrap();
        let edges = ext.extract_module_edges(
            "export { foo } from './bar';\nexport * from './baz';\n",
            "app.ts",
        );
        let kinds: Vec<crate::graph::EdgeKind> = edges.iter().map(|e| e.kind).collect();
        assert!(kinds.contains(&crate::graph::EdgeKind::ReExport));
        assert_eq!(edges.len(), 2);
    }

    #[test]
    fn non_ts_extension_yields_no_module_edges() {
        let mut ext = SymbolExtractor::new().unwrap();
        let edges = ext.extract_module_edges("import { foo } from './bar';\n", "app.js");
        assert!(edges.is_empty());
    }
}
