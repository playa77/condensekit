"""In-memory document extraction and immediate-child folder scanning."""

from __future__ import annotations

import io
import posixpath
import re
import zipfile
from pathlib import Path
from urllib.parse import unquote

from bs4 import BeautifulSoup, Comment, Doctype, NavigableString, ProcessingInstruction, Tag
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from lxml import etree
from pypdf import PdfReader
from striprtf.striprtf import rtf_to_text

from .errors import Cancelled, ExtractionError, UnsupportedSourceError
from .naming import is_source_name

_EXTENSION_KINDS = {
    ".txt": "text",
    ".rst": "text",
    ".tex": "text",
    ".org": "text",
    ".adoc": "text",
    ".md": "markdown",
    ".html": "html",
    ".htm": "html",
    ".pdf": "pdf",
    ".docx": "docx",
    ".odt": "odt",
    ".rtf": "rtf",
    ".epub": "epub",
    ".fb2": "fb2",
}

# Archive inputs are untrusted: cap entry counts, per-entry/total uncompressed
# sizes and compression ratios before handing anything to a format parser.
MAX_ZIP_ENTRIES = 2048
MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024
MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024
MAX_ZIP_RATIO = 200.0
_ZIP_RATIO_MIN_BYTES = 64 * 1024

_SKIP_HTML_TAGS = ("script", "style", "noscript", "template", "head")
_BLOCK_HTML_TAGS = {
    "address",
    "article",
    "aside",
    "blockquote",
    "dd",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "ul",
}

_ALLOWED_EPUB_ENCRYPTION = {
    "http://www.idpf.org/2008/embedding",
    "http://ns.adobe.com/pdf/enc#RC",
}

_FB2_BLOCK_TAGS = {
    "title",
    "subtitle",
    "p",
    "v",
    "text-author",
    "date",
    "epigraph",
}


def _decode_text(data: bytes, label: str) -> str:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ExtractionError(f"{label} is not valid UTF-8 or Windows-1252 text")


def _normalize_text(text: str, kind: str, source: Path) -> tuple[str, str]:
    normalized = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        raise ExtractionError(f"No text could be extracted from {source.name}")
    return normalized, kind


def _visible_text_from_soup(soup: BeautifulSoup) -> str:
    """Render visible text, keeping block boundaries and dropping scripts/styles."""
    for tag in soup.find_all(list(_SKIP_HTML_TAGS)):
        tag.decompose()

    chunks: list[str] = []

    def walk(node: object) -> None:
        if isinstance(node, NavigableString):
            if not isinstance(node, (Comment, Doctype, ProcessingInstruction)):
                chunks.append(str(node))
            return
        if not isinstance(node, Tag):
            return
        name = (node.name or "").lower()
        if name == "br":
            chunks.append("\n")
            return
        is_block = name in _BLOCK_HTML_TAGS
        if is_block:
            chunks.append("\n")
        for child in node.children:
            walk(child)
        if is_block:
            chunks.append("\n")

    for child in soup.children:
        walk(child)
    raw = "".join(chunks)
    raw = re.sub(r"[ \t\f\v\u00a0]+", " ", raw)
    raw = re.sub(r" *\n *", "\n", raw)
    raw = re.sub(r"\n{3,}", "\n\n", raw)
    return raw.strip()


def _html_to_text(data: bytes, *, label: str = "HTML document") -> str:
    decoded = _decode_text(data, label)
    try:
        soup = BeautifulSoup(decoded, "lxml")
        return _visible_text_from_soup(soup)
    except ExtractionError:
        raise
    except Exception as exc:  # pragma: no cover - defensive parser guard
        raise ExtractionError(f"Could not parse {label}: {exc}") from exc


def _extract_pdf_document(data: bytes) -> tuple[str, str | None]:
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as exc:
        raise ExtractionError(f"Could not read PDF document: {exc}") from exc
    if getattr(reader, "is_encrypted", False):
        raise ExtractionError("PDF is encrypted or password-protected")

    pdf_title: str | None = None
    try:
        metadata = reader.metadata
        raw_title = getattr(metadata, "title", None) if metadata is not None else None
        if isinstance(raw_title, str):
            cleaned = re.sub(r"\s+", " ", raw_title).strip()
            if cleaned:
                pdf_title = cleaned
    except Exception:
        pdf_title = None

    parts: list[str] = []
    try:
        for page in reader.pages:
            try:
                page_text = page.extract_text() or ""
            except Exception as exc:
                raise ExtractionError(f"Could not extract text from PDF page: {exc}") from exc
            if page_text.strip():
                parts.append(page_text.strip())
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError(f"Could not read PDF pages: {exc}") from exc

    text = "\n\n".join(parts)
    if not text.strip():
        raise ExtractionError(
            "PDF contains no extractable text layer (image-only PDFs are not supported)"
        )
    return text, pdf_title


def _open_zip(data: bytes, label: str) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError, EOFError) as exc:
        raise ExtractionError(f"{label} is not a valid ZIP archive") from exc

    infos = archive.infolist()
    if len(infos) > MAX_ZIP_ENTRIES:
        archive.close()
        raise ExtractionError(
            f"{label} contains too many archive entries ({len(infos)} > {MAX_ZIP_ENTRIES})"
        )

    total = 0
    for info in infos:
        if info.flag_bits & 0x1:
            archive.close()
            raise ExtractionError(f"{label} contains encrypted archive entries")
        size = int(info.file_size)
        if size < 0 or size > MAX_ZIP_ENTRY_BYTES:
            archive.close()
            raise ExtractionError(f"{label} contains an oversized archive entry: {info.filename}")
        total += size
        if total > MAX_ZIP_TOTAL_BYTES:
            archive.close()
            raise ExtractionError(f"{label} expands beyond the allowed archive size")
        if size >= _ZIP_RATIO_MIN_BYTES:
            compressed = int(info.compress_size)
            if compressed <= 0 or size / compressed > MAX_ZIP_RATIO:
                archive.close()
                raise ExtractionError(
                    f"{label} contains an entry with an unsafe compression ratio: {info.filename}"
                )
    return archive


def _read_zip_entry(
    archive: zipfile.ZipFile,
    name: str,
    label: str,
    *,
    required: bool = True,
) -> bytes:
    try:
        info = archive.getinfo(name)
    except KeyError:
        if required:
            raise ExtractionError(f"{label} is missing the required entry {name}") from None
        return b""
    if info.file_size > MAX_ZIP_ENTRY_BYTES:
        raise ExtractionError(f"{label} entry {name} is too large")
    try:
        with archive.open(info) as handle:
            data = handle.read(MAX_ZIP_ENTRY_BYTES + 1)
    except (zipfile.BadZipFile, OSError, RuntimeError, EOFError) as exc:
        raise ExtractionError(f"Could not read {name} from {label}: {exc}") from exc
    if len(data) > MAX_ZIP_ENTRY_BYTES:
        raise ExtractionError(f"{label} entry {name} is too large")
    return data


def _parse_xml(data: bytes, label: str) -> etree._Element:
    if b"<!ENTITY" in data.upper():
        raise ExtractionError(f"{label} contains an unsupported XML entity declaration")
    parser = etree.XMLParser(
        resolve_entities=False,
        no_network=True,
        load_dtd=False,
        dtd_validation=False,
        recover=False,
        huge_tree=False,
        remove_comments=True,
    )
    try:
        root = etree.fromstring(data, parser=parser)
    except (etree.XMLSyntaxError, ValueError, OSError) as exc:
        raise ExtractionError(f"Could not parse {label} XML: {exc}") from exc
    if root is None:
        raise ExtractionError(f"Could not parse {label} XML: empty document")
    return root


def _local_name(tag: object) -> str:
    if not isinstance(tag, str):
        return ""
    return tag.rsplit("}", 1)[-1]


def _extract_docx(data: bytes) -> str:
    label = "DOCX document"
    with _open_zip(data, label) as archive:
        # python-docx uses lxml internally; reject declared entities before its
        # parser sees any package XML.
        for info in archive.infolist():
            lower = info.filename.lower()
            if lower.endswith((".xml", ".rels")):
                raw = _read_zip_entry(archive, info.filename, label)
                if b"<!ENTITY" in raw.upper():
                    raise ExtractionError(f"{label} contains an unsupported XML entity declaration")

    try:
        document = Document(io.BytesIO(data))
    except Exception as exc:
        raise ExtractionError(f"Could not read DOCX document: {exc}") from exc

    blocks: list[str] = []
    try:
        for item in document.iter_inner_content():
            if isinstance(item, Paragraph):
                text = item.text.strip()
                if text:
                    blocks.append(text)
            elif isinstance(item, Table):
                rows: list[str] = []
                for row in item.rows:
                    cells = [re.sub(r"\s+", " ", cell.text).strip() for cell in row.cells]
                    if any(cells):
                        rows.append(" | ".join(cells).strip())
                if rows:
                    blocks.append("\n".join(rows))
    except Exception as exc:
        raise ExtractionError(f"Could not read DOCX content: {exc}") from exc
    return "\n\n".join(blocks)


def _odt_node_text(node: etree._Element) -> str:
    text_ns = "urn:oasis:names:tc:opendocument:xmlns:text:1.0"
    parts: list[str] = [node.text or ""]
    for child in node:
        name = _local_name(child.tag)
        if name == "s":
            raw_count = child.get(f"{{{text_ns}}}c") or "1"
            try:
                count = max(1, min(int(raw_count), 1000))
            except ValueError:
                count = 1
            parts.append(" " * count)
        elif name == "tab":
            parts.append("\t")
        elif name == "line-break":
            parts.append("\n")
        else:
            parts.append(_odt_node_text(child))
        if child.tail:
            parts.append(child.tail)
    return "".join(parts)


def _extract_odt(data: bytes) -> str:
    label = "ODT document"
    with _open_zip(data, label) as archive:
        content_xml = _read_zip_entry(archive, "content.xml", label)
    root = _parse_xml(content_xml, "ODT content")
    lines: list[str] = []

    def collect(element: etree._Element) -> None:
        for child in element:
            name = _local_name(child.tag)
            if name in {"h", "p"}:
                text = _odt_node_text(child).strip()
                if text:
                    lines.append(text)
            else:
                collect(child)

    collect(root)
    return "\n".join(lines)


def _extract_rtf(data: bytes) -> str:
    decoded = _decode_text(data, "RTF document")
    try:
        return rtf_to_text(decoded)
    except Exception as exc:
        raise ExtractionError(f"Could not parse RTF document: {exc}") from exc


def _extract_epub(data: bytes) -> str:
    label = "EPUB"
    with _open_zip(data, label) as archive:
        names = set(archive.namelist())

        if "META-INF/encryption.xml" in names:
            enc_data = _read_zip_entry(archive, "META-INF/encryption.xml", label)
            enc_root = _parse_xml(enc_data, "EPUB encryption metadata")
            has_encrypted_data = False
            algorithms: list[str] = []
            for element in enc_root.iter():
                name = _local_name(element.tag)
                if name == "EncryptedData":
                    has_encrypted_data = True
                elif name == "EncryptionMethod":
                    algorithm = element.get("Algorithm") or ""
                    algorithms.append(algorithm)
                    # Font obfuscation is normal and readable; any other
                    # encryption method indicates DRM-protected content.
                    if algorithm not in _ALLOWED_EPUB_ENCRYPTION:
                        raise ExtractionError("EPUB is DRM-protected and cannot be read")
            if has_encrypted_data and not algorithms:
                raise ExtractionError("EPUB is DRM-protected and cannot be read")

        container_data = _read_zip_entry(archive, "META-INF/container.xml", label)
        container_root = _parse_xml(container_data, "EPUB container")
        opf_path: str | None = None
        for element in container_root.iter():
            if _local_name(element.tag) == "rootfile":
                candidate = element.get("full-path")
                if candidate:
                    opf_path = candidate.lstrip("/")
                    break
        if not opf_path:
            raise ExtractionError("EPUB is missing its package document")

        package_data = _read_zip_entry(archive, opf_path, label)
        package_root = _parse_xml(package_data, "EPUB package document")
        opf_dir = posixpath.dirname(opf_path)
        manifest: dict[str, tuple[str, str]] = {}
        spine: list[str] = []
        for element in package_root.iter():
            name = _local_name(element.tag)
            if name == "item":
                item_id = element.get("id")
                href = element.get("href")
                if item_id and href:
                    manifest[item_id] = (href, element.get("media-type") or "")
            elif name == "itemref":
                idref = element.get("idref")
                if idref:
                    spine.append(idref)

        if not manifest or not spine:
            raise ExtractionError("EPUB has no readable reading spine")

        parts: list[str] = []
        for idref in spine:
            item = manifest.get(idref)
            if not item:
                continue
            href = item[0].split("#", 1)[0]
            href = unquote(href)
            if not href:
                continue
            resolved = (
                posixpath.normpath(posixpath.join(opf_dir, href))
                if opf_dir
                else posixpath.normpath(href)
            )
            resolved = resolved.lstrip("/")
            if resolved not in names:
                raise ExtractionError(f"EPUB spine item is missing from the archive: {resolved}")
            raw = _read_zip_entry(archive, resolved, label)
            text = _html_to_text(raw, label="EPUB content document")
            if text.strip():
                parts.append(text.strip())

    if not parts:
        raise ExtractionError("EPUB contains no readable text")
    return "\n\n".join(parts)


def _extract_fb2(data: bytes) -> str:
    root = _parse_xml(data, "FB2 document")
    bodies: list[str] = []

    def collect(element: etree._Element, lines: list[str]) -> None:
        for child in element:
            name = _local_name(child.tag)
            if name in _FB2_BLOCK_TAGS:
                text = re.sub(r"\s+", " ", "".join(child.itertext())).strip()
                if text:
                    lines.append(text)
            else:
                collect(child, lines)

    for element in root.iter():
        if _local_name(element.tag) != "body":
            continue
        lines: list[str] = []
        collect(element, lines)
        if not lines:
            fallback = re.sub(r"\s+", " ", "".join(element.itertext())).strip()
            if fallback:
                lines.append(fallback)
        if lines:
            bodies.append("\n".join(lines))
    return "\n\n".join(bodies)


def extract_file(path: Path) -> tuple[str, str]:
    """Extract normalized plain text and a format kind from a source file."""
    path = Path(path)
    kind = _EXTENSION_KINDS.get(path.suffix.lower())
    if kind is None:
        extension = path.suffix or "(no extension)"
        raise UnsupportedSourceError(f"Unsupported source type: {extension}")

    if not path.exists():
        raise ExtractionError(f"Source file does not exist: {path}")
    if not path.is_file():
        raise ExtractionError(f"Source path is not a regular file: {path}")
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise ExtractionError(f"Could not read {path.name}: {exc}") from exc

    if kind in {"text", "markdown"}:
        text = _decode_text(data, path.name)
    elif kind == "html":
        text = _html_to_text(data, label=path.name)
    elif kind == "pdf":
        text, _title = _extract_pdf_document(data)
    elif kind == "docx":
        text = _extract_docx(data)
    elif kind == "odt":
        text = _extract_odt(data)
    elif kind == "rtf":
        text = _extract_rtf(data)
    elif kind == "epub":
        text = _extract_epub(data)
    elif kind == "fb2":
        text = _extract_fb2(data)
    else:  # pragma: no cover - guarded by _EXTENSION_KINDS
        raise UnsupportedSourceError(f"Unsupported source type: {path.suffix}")

    return _normalize_text(text, kind, path)


def scan_folder(folder: Path, *, cancel: object = None) -> list[Path]:
    """Return immediate, supported source files sorted case-insensitively."""
    folder = Path(folder)
    if not folder.exists():
        raise ExtractionError(f"Folder does not exist: {folder}")
    if not folder.is_dir():
        raise ExtractionError(f"Not a folder: {folder}")
    try:
        entries = list(folder.iterdir())
    except OSError as exc:
        raise ExtractionError(f"Could not scan folder {folder}: {exc}") from exc

    sources: list[Path] = []
    for entry in entries:
        if cancel is not None and bool(cancel.is_set()):  # type: ignore[attr-defined]
            raise Cancelled("Cancelled while scanning folder")
        if not is_source_name(entry.name):
            continue
        try:
            if entry.is_file():
                sources.append(entry)
        except OSError:
            continue
    sources.sort(key=lambda item: item.name.casefold())
    return sources
