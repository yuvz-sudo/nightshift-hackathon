# Reads Python source on standard input. Prints its functions and the small changes that would break it, as JSON.
# Offsets count UTF-16 units, as JavaScript strings do.
import ast
import json
import sys

FLIPPED = {
    ast.Eq: ("==", "!="), ast.NotEq: ("!=", "=="), ast.Lt: ("<", ">="), ast.GtE: (">=", "<"), ast.Gt: (">", "<="),
    ast.LtE: ("<=", ">"), ast.NotIn: ("not in", "in"), ast.In: ("in", "not in"), ast.IsNot: ("is not", "is"), ast.Is: ("is", "is not"),
}

text = sys.stdin.buffer.read().decode("utf-8")
lines = [line + "\n" for line in text.split("\n")]
units = [0]
points = [0]
for line in lines:
    units.append(units[-1] + len(line.encode("utf-16-le")) // 2)
    points.append(points[-1] + len(line))

functions = []
changes = []


def column(line, offset):
    return lines[line - 1].encode("utf-8")[:offset].decode("utf-8")


def unit(line, offset):
    return units[line - 1] + len(column(line, offset).encode("utf-16-le")) // 2


def point(line, offset):
    return points[line - 1] + len(column(line, offset))


def add(line, first, last, replacement, what):
    changes.append({"line": line, "start": unit(*first), "end": unit(*last), "replacement": replacement, "what": what})


def start(node):
    return (node.lineno, node.col_offset)


def end(node):
    return (node.end_lineno, node.end_col_offset)


def visit(node, names):
    if isinstance(node, ast.JoinedStr):
        return
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        names = [*names, node.name]
        if not isinstance(node, ast.ClassDef):
            functions.append({"name": ".".join(names), "startLine": node.lineno, "endLine": node.end_lineno})
    if isinstance(node, ast.Compare) and len(node.ops) == 1:
        old, new = FLIPPED[type(node.ops[0])]
        first, last = end(node.left), start(node.comparators[0])
        between = text[point(*first):point(*last)]
        if between.count(old) == 1:
            add(node.lineno, first, last, between.replace(old, new), "a comparison was flipped")
    if isinstance(node, ast.Constant):
        source = text[point(*start(node)):point(*end(node))]
        if isinstance(node.value, bool):
            add(node.lineno, start(node), end(node), str(not node.value), "True and False were swapped")
        elif isinstance(node.value, int) and source.isdigit():
            add(node.lineno, start(node), end(node), str(node.value + 1), "a number was changed")
    if isinstance(node, ast.Return) and node.value is not None:
        if not (isinstance(node.value, ast.Constant) and node.value.value is None):
            # Parentheses around the value are not part of it, so the whole statement is replaced.
            add(node.lineno, start(node), end(node), "return None", "a return value was dropped")
    for child in ast.iter_child_nodes(node):
        visit(child, names)


visit(ast.parse(text), [])
json.dump({"functions": functions, "changes": changes}, sys.stdout)
