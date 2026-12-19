"""Validate Pocket Bot decks, then open and round-trip them with python-pptx."""

import io
import posixpath
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from pptx import Presentation

CT = "{http://schemas.openxmlformats.org/package/2006/content-types}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
TYPES = "application/vnd.openxmlformats-officedocument."


def validate(package):
    with ZipFile(package) as archive:
        names = archive.namelist()
        assert archive.testzip() is None and len(names) == len(set(names))
        assert all(info.compress_type in (ZIP_STORED, ZIP_DEFLATED) for info in archive.infolist())
        xml = {name: ET.fromstring(archive.read(name)) for name in names}
    types = xml["[Content_Types].xml"]
    assert types.tag == CT + "Types"
    defaults = {node.attrib["Extension"]: node.attrib["ContentType"] for node in types.findall(CT + "Default")}
    overrides = {node.attrib["PartName"][1:]: node.attrib["ContentType"] for node in types.findall(CT + "Override")}
    assert len(defaults) + len(overrides) == len(types) and overrides.keys() <= xml.keys()
    assert defaults["rels"] == "application/vnd.openxmlformats-package.relationships+xml"
    assert all(name == "[Content_Types].xml" or name in overrides or name.rsplit(".", 1)[-1] in defaults for name in names)
    relationships = {}
    for name, root in xml.items():
        if not name.endswith(".rels"):
            continue
        assert root.tag == REL + "Relationships"
        folder, _, leaf = name.rpartition("/_rels/")
        owner = "" if name == "_rels/.rels" else posixpath.join(folder, leaf.removesuffix(".rels"))
        assert not owner or owner in xml
        by_id = relationships.setdefault(owner, {})
        for node in root:
            assert node.tag == REL + "Relationship" and node.get("TargetMode", "Internal") == "Internal"
            ident, target = node.attrib["Id"], node.attrib["Target"]
            target = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(posixpath.dirname(owner), target))
            assert ident not in by_id and target in xml, (name, ident, target)
            by_id[ident] = (node.attrib["Type"], target)
    for owner, root in xml.items():
        for node in root.iter():
            for attribute, rid in node.attrib.items():
                if attribute.startswith(R):
                    assert rid in relationships.get(owner, {}), (owner, rid)

    def part(owner, kind, expected_root, content_type, rid=None):
        matches = [target for ident, (relation, target) in relationships[owner].items()
                   if (rid is None or ident == rid) and relation == R[1:-1] + "/" + kind]
        assert len(matches) == 1, (owner, kind)
        path = matches[0]
        assert xml[path].tag == expected_root and overrides[path] == TYPES + content_type + "+xml"
        return path

    main = part("", "officeDocument", P + "presentation", "presentationml.presentation.main")
    master_id, = xml[main].find(P + "sldMasterIdLst")
    assert 2**31 <= int(master_id.attrib["id"]) < 2**32
    master = part(main, "slideMaster", P + "sldMaster", "presentationml.slideMaster", master_id.attrib[R + "id"])
    layout_id, = xml[master].find(P + "sldLayoutIdLst")
    assert 2**31 <= int(layout_id.attrib["id"]) < 2**32
    layout = part(master, "slideLayout", P + "sldLayout", "presentationml.slideLayout", layout_id.attrib[R + "id"])
    assert part(layout, "slideMaster", P + "sldMaster", "presentationml.slideMaster") == master
    theme = part(master, "theme", A + "theme", "theme")
    styles = xml[theme].find(f"{A}themeElements/{A}fmtScheme")
    for name in ("fillStyleLst", "lnStyleLst", "effectStyleLst", "bgFillStyleLst"):
        assert len(styles.find(A + name)) >= 3, name
    seen_ids = set()
    seen_rids = set()
    for node in xml[main].find(P + "sldIdLst"):
        ident, rid = int(node.attrib["id"]), node.attrib[R + "id"]
        assert 256 <= ident < 2**31 and ident not in seen_ids and rid not in seen_rids
        seen_ids.add(ident)
        seen_rids.add(rid)
        slide = part(main, "slide", P + "sld", "presentationml.slide", rid)
        assert part(slide, "slideLayout", P + "sldLayout", "presentationml.slideLayout") == layout
        for shape in xml[slide].iter(P + "sp"):
            transform = shape.find(f"{P}spPr/{A}xfrm")
            off, ext = transform.find(A + "off"), transform.find(A + "ext")
            assert all(-27273042329600 <= int(off.attrib[k]) <= 27273042316900 for k in ("x", "y"))
            assert all(0 < int(ext.attrib[k]) <= 27273042316900 for k in ("cx", "cy"))
            body = shape.find(P + "txBody")
            assert body is None or body.find(A + "p") is not None
    return len(seen_ids)


def read_slides(deck):
    return [[(shape.name, shape.text_frame.text if shape.has_text_frame else None)
             for shape in slide.shapes] for slide in deck.slides]


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        path = Path(arg)
        count = validate(path)
        deck = Presentation(path)
        slides = read_slides(deck)
        assert len(slides) == count
        result = io.BytesIO()
        deck.save(result)
        result.seek(0)
        assert validate(result) == count
        result.seek(0)
        assert read_slides(Presentation(result)) == slides
        print(f"PASS {path.name}: {count} slides; ZIP CRC, XML, Content_Types, relationships, and python-pptx round-trip")
