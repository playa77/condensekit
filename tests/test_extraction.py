from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pytest
from docx import Document
from pypdf import PdfReader, PdfWriter

from condensekit_plugin import extraction
from condensekit_plugin.errors import ExtractionError, UnsupportedSourceError
from condensekit_plugin.extraction import extract_file, scan_folder


def minimal_pdf(text: str = "Hello PDF") -> bytes:
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
        ),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length "
        + str(len(stream)).encode("ascii")
        + b" >>\nstream\n"
        + stream
        + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode("ascii")
    out += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        out += f"{offset:010d} 00000 n \n".encode("ascii")
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode("ascii")
    return bytes(out)


def make_epub(
    *,
    encryption_xml: str | None = None,
    spine: tuple[str, ...] = ("OEBPS/ch1.xhtml", "OEBPS/ch2.xhtml"),
) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/epub+zip")
        archive.writestr(
            "META-INF/container.xml",
            """<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>""",
        )
        if encryption_xml:
            archive.writestr("META-INF/encryption.xml", encryption_xml)
        archive.writestr(
            "OEBPS/ch1.xhtml", "<html><body><h1>First Chapter</h1><p>Alpha text.</p></body></html>"
        )
        archive.writestr(
            "OEBPS/ch2.xhtml", "<html><body><script>bad()</script><p>Beta text.</p></body></html>"
        )
        items = "".join(
            f'<item id="c{index}" href="ch{index}.xhtml" media-type="application/xhtml+xml"/>'
            for index in range(1, len(spine) + 1)
        )
        refs = "".join(f'<itemref idref="c{spine.index(path) + 1}"/>' for path in spine)
        archive.writestr(
            "OEBPS/content.opf",
            f"""<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <manifest>{items}</manifest>
  <spine>{refs}</spine>
</package>""",
        )
    return buffer.getvalue()


def make_odt(content_xml: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("mimetype", "application/vnd.oasis.opendocument.text")
        archive.writestr("content.xml", content_xml)
    return buffer.getvalue()


def test_extract_text_and_markdown_and_cp1252(tmp_path: Path) -> None:
    text_path = tmp_path / "note.txt"
    text_path.write_bytes("Grüße\r\nfrom Berlin\r\n".encode("cp1252"))
    text, kind = extract_file(text_path)
    assert kind == "text"
    assert text == "Grüße\nfrom Berlin"

    md_path = tmp_path / "note.md"
    md_path.write_text("# Title\n\nRaw *markdown* body\n", encoding="utf-8")
    text, kind = extract_file(md_path)
    assert kind == "markdown"
    assert text == "# Title\n\nRaw *markdown* body"


def test_extract_html_removes_scripts_styles_and_head(tmp_path: Path) -> None:
    html_path = tmp_path / "page.html"
    html_path.write_text(
        """<html><head><title>Hidden</title><style>p { color: red; }</style></head>
<body><script>alert("bad")</script><h1>Heading</h1><p>Hello <b>world</b>.</p>
<p>Second&#160;paragraph</p></body></html>""",
        encoding="utf-8",
    )
    text, kind = extract_file(html_path)
    assert kind == "html"
    assert "Heading" in text
    assert "Hello world." in text
    assert "Second paragraph" in text
    assert "alert" not in text
    assert "color: red" not in text
    assert "Hidden" not in text


def test_extract_pdf_and_reject_encrypted(tmp_path: Path) -> None:
    pdf_path = tmp_path / "doc.pdf"
    pdf_path.write_bytes(minimal_pdf("Hello PDF layer"))
    assert (
        PdfReader(io.BytesIO(pdf_path.read_bytes())).pages[0].extract_text().startswith("Hello PDF")
    )
    text, kind = extract_file(pdf_path)
    assert kind == "pdf"
    assert "Hello PDF layer" in text

    encrypted = tmp_path / "locked.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    writer.encrypt("secret")
    output = io.BytesIO()
    writer.write(output)
    encrypted.write_bytes(output.getvalue())
    with pytest.raises(ExtractionError, match="encrypted|password"):
        extract_file(encrypted)

    empty_pdf = tmp_path / "empty.pdf"
    empty_pdf.write_bytes(minimal_pdf(""))
    with pytest.raises(ExtractionError):
        extract_file(empty_pdf)


def test_extract_docx_paragraphs_and_tables(tmp_path: Path) -> None:
    path = tmp_path / "doc.docx"
    document = Document()
    document.add_paragraph("First paragraph")
    table = document.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Left cell"
    table.cell(0, 1).text = "Right cell"
    document.add_paragraph("After table")
    document.save(path)

    text, kind = extract_file(path)
    assert kind == "docx"
    assert "First paragraph" in text
    assert "Left cell" in text
    assert "Right cell" in text
    assert "After table" in text


def test_extract_odt_headings_and_paragraphs(tmp_path: Path) -> None:
    content = """<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
 xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
 <office:body><office:text>
  <text:h text:outline-level="1">ODT Heading</text:h>
  <text:p>Body <text:span>with span</text:span> text</text:p>
  <text:p>Spaced<text:s text:c="2"/>words</text:p>
 </office:text></office:body>
</office:document-content>"""
    path = tmp_path / "doc.odt"
    path.write_bytes(make_odt(content))
    text, kind = extract_file(path)
    assert kind == "odt"
    assert "ODT Heading" in text
    assert "Body with span text" in text
    assert "Spaced  words" in text


def test_extract_rtf(tmp_path: Path) -> None:
    path = tmp_path / "doc.rtf"
    path.write_text(r"{\rtf1\ansi Hello \b bold\b0\par Second line}", encoding="ascii")
    text, kind = extract_file(path)
    assert kind == "rtf"
    assert "Hello" in text and "bold" in text
    assert "Second line" in text


def test_extract_epub_spine_order_and_drm_handling(tmp_path: Path) -> None:
    path = tmp_path / "book.epub"
    path.write_bytes(make_epub())
    text, kind = extract_file(path)
    assert kind == "epub"
    assert text.index("First Chapter") < text.index("Beta text")
    assert "Alpha text." in text
    assert "bad()" not in text

    font_only = tmp_path / "font-obfuscated.epub"
    font_only.write_bytes(
        make_epub(
            encryption_xml="""<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
 xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
 <enc:EncryptedData>
  <enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>
  <enc:CipherData><enc:CipherReference URI="OEBPS/font.otf"/></enc:CipherData>
 </enc:EncryptedData>
</encryption>""",
        )
    )
    text, _ = extract_file(font_only)
    assert "Alpha text." in text

    drm = tmp_path / "drm.epub"
    drm.write_bytes(
        make_epub(
            encryption_xml="""<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
 xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
 <enc:EncryptedData>
  <enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
 </enc:EncryptedData>
</encryption>""",
        )
    )
    with pytest.raises(ExtractionError, match="DRM"):
        extract_file(drm)


def test_extract_fb2_body_only(tmp_path: Path) -> None:
    path = tmp_path / "book.fb2"
    path.write_text(
        """<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
 <description><title-info><book-title>Should Not Appear</book-title></title-info></description>
 <body><section><title><p>Section Title</p></title><p>First <emphasis>body</emphasis> paragraph.</p><p>Second paragraph.</p></section></body>
 <binary id="cover.jpg">AAAA</binary>
</FictionBook>""",
        encoding="utf-8",
    )
    text, kind = extract_file(path)
    assert kind == "fb2"
    assert "Section Title" in text
    assert "First body paragraph." in text
    assert "Second paragraph." in text
    assert "Should Not Appear" not in text
    assert "AAAA" not in text


def test_extraction_errors_and_xml_entity_rejection(tmp_path: Path) -> None:
    unsupported = tmp_path / "data.json"
    unsupported.write_text("{}", encoding="utf-8")
    with pytest.raises(UnsupportedSourceError):
        extract_file(unsupported)

    empty = tmp_path / "empty.txt"
    empty.write_text("  \n\t ", encoding="utf-8")
    with pytest.raises(ExtractionError):
        extract_file(empty)

    missing = tmp_path / "missing.txt"
    with pytest.raises(ExtractionError):
        extract_file(missing)

    bad_zip = tmp_path / "bad.docx"
    bad_zip.write_bytes(b"not a zip")
    with pytest.raises(ExtractionError):
        extract_file(bad_zip)

    entity_odt = tmp_path / "entity.odt"
    entity_odt.write_bytes(
        make_odt(
            """<?xml version="1.0"?>
<!DOCTYPE x [<!ENTITY secret SYSTEM "file:///etc/passwd">]>
<office:document-content
 xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
 <office:body><office:text><text:p>&secret;</text:p></office:text></office:body>
</office:document-content>"""
        )
    )
    with pytest.raises(ExtractionError, match="entity"):
        extract_file(entity_odt)


def test_zip_bounds_reject_too_many_entries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(extraction, "MAX_ZIP_ENTRIES", 2)
    path = tmp_path / "many.odt"
    path.write_bytes(make_odt("<content/>"))
    # make_odt writes 2 entries; adding a third makes it exceed the reduced cap.
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("a", "1")
        archive.writestr("b", "2")
        archive.writestr("c", "3")
    path.write_bytes(buffer.getvalue())
    with pytest.raises(ExtractionError, match="too many"):
        extract_file(path)


def test_scan_folder_immediate_whitelisted_sorted(tmp_path: Path) -> None:
    for name in (
        "b.txt",
        "A.md",
        "c.PDF",
        "z.html",
        "notes.5x.md",
        "notes.analysis.md",
        "2026-12-29-001.txt",
        "data.json",
        "config.yaml",
    ):
        (tmp_path / name).write_text("x", encoding="utf-8")
    nested = tmp_path / "nested"
    nested.mkdir()
    (nested / "inside.txt").write_text("x", encoding="utf-8")
    (tmp_path / "folder.txt").mkdir()

    found = scan_folder(tmp_path)
    assert [item.name for item in found] == ["A.md", "b.txt", "c.PDF", "z.html"]

    with pytest.raises(ExtractionError):
        scan_folder(tmp_path / "does-not-exist")
    with pytest.raises(ExtractionError):
        scan_folder(tmp_path / "b.txt")
