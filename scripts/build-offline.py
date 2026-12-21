#!/usr/bin/env python3
"""Put CSS, JS and fonts into one HTML file that opens with no network. Standard library only."""
import base64
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "offline" / "RCIP_prototype_offline.html"


def swap(html: str, old: str, new: str) -> str:
    if html.count(old) != 1:
        raise SystemExit(f"Expected exactly one '{old}' in index.html")
    return html.replace(old, new)


def main() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")

    def font(match: re.Match) -> str:
        data = base64.b64encode((ROOT / match[1]).read_bytes()).decode()
        return f'url("data:font/woff2;base64,{data}")'

    css = re.sub(r'url\("(assets/[^"]+\.woff2)"\)', font, css)
    html = swap(html, '<link rel="stylesheet" href="styles.css">', f"<style>\n{css}</style>")
    for name in ("data.js", "app.js"):
        js = (ROOT / name).read_text(encoding="utf-8").replace("</script", "<\\/script")
        html = swap(html, f'<script src="{name}"></script>', f"<script>\n{js}</script>")

    left = re.findall(r'(?:src|href)="(?!data:|#)[^"]+"|url\("(?!data:)[^"]*"\)', html)
    if left:
        raise SystemExit(f"External references left: {left}")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
