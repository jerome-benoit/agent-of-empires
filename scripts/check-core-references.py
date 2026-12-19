#!/usr/bin/env python3
"""Fail when core code gains a reference to `server`, `tui` or `cli`.

Scan `aoe-core/src/`, including unit test code. The baseline in
`scripts/core-references.txt` is empty after the #4504 extraction.

Usage:
    python3 scripts/check-core-references.py [--update | --self-test]
"""

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
LIMITS = REPO_ROOT / "scripts" / "core-references.txt"
OUTER = ("server", "tui", "cli")

# Comments, strings and character literals, which may name a path without using it.
SKIP = re.compile(
    r"""//[^\n]*|/\*.*?\*/|b?r(#*)".*?"\1|b?"(?:\\.|[^"\\])*"|b?'(?:\\.[^']*|[^'\\])'""", re.S
)
PATH = re.compile(r"\b(?:crate|agent_of_empires)\s*::\s*(?:(\w+)|(\{))")


def grouped(source: str, start: int) -> list[str]:
    """The first names inside the `use crate::{...}` group that opens before `start`."""
    names, depth, i = [], 1, start
    expect = True
    while depth and i < len(source):
        word = re.compile(r"\w+").match(source, i)
        if word:
            if depth == 1 and expect:
                names.append(word[0])
                expect = False
            i = word.end()
            continue
        depth += {"{": 1, "}": -1}.get(source[i], 0)
        expect = expect or (depth == 1 and source[i] == ",")
        i += 1
    return names


def references(source: str) -> int:
    source = SKIP.sub(" ", source)
    found = 0
    for match in PATH.finditer(source):
        names = [match[1]] if match[1] else grouped(source, match.end())
        found += sum(name in OUTER for name in names)
    return found


def count(root: Path) -> dict[str, int]:
    counts = {}
    core = root / "aoe-core" / "src"
    if not (core / "lib.rs").is_file():
        raise FileNotFoundError(core / "lib.rs")
    for path in sorted(core.rglob("*.rs")):
        if found := references(path.read_text()):
            counts[path.relative_to(root).as_posix()] = found
    return counts


def read_limits() -> dict[str, int]:
    rows = (line.split() for line in LIMITS.read_text().splitlines() if line)
    return {path: int(limit) for limit, path in rows}


def self_test() -> None:
    cases = [
        ("use crate::server::AppState;", 1),
        ("use agent_of_empires::server::AppState;", 1),
        ("crate::cli::serve::run(); crate::session::x();", 1),
        ("use crate::{acp::{cli, tui}, server::{a, b}, tui};", 2),
        ("use crate::{\n    session,\n    cli::serve,\n};", 1),
        ("// crate::server::x\n/* crate::tui */ let s = \"crate::cli\";", 0),
        ('let s = r#"crate::server "x" "#; crate::server::y();', 1),
        ("fn f<'a>(x: &'a str) { crate::tui::g(x, '\"'); crate::tui::h('\\''); }", 2),
        ("crate::server_info::x(); crate::session::server::y();", 0),
    ]
    for source, want in cases:
        got = references(source)
        assert got == want, f"{source!r}: {got} references, expected {want}"


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0
    counts = count(REPO_ROOT)
    if "--update" in sys.argv:
        LIMITS.write_text("".join(f"{n} {path}\n" for path, n in counts.items()))
        return 0
    limits = read_limits()
    over = {path: n for path, n in counts.items() if n > limits.get(path, 0)}
    for path, n in over.items():
        print(f"{path}: {n} references to server, tui or cli; {limits.get(path, 0)} allowed")
    if over:
        print(
            "\nCore code must not use these modules. Put what both sides need in a core module,\n"
            "or move the code that needs them out of core. After moving a file inside core, run\n"
            "`python3 scripts/check-core-references.py --update`."
        )
        return 1
    if counts != limits:
        print("References went down. `--update` lowers the limits; doing so is optional here.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
