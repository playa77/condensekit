import importlib.util
import io
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("condensekit_hermes_installer", ROOT / "installer" / "condensekit_hermes.py")
installer = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(installer)


def payload_bytes(extra: tuple[str, str] | None = None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("condensekit/plugin.yaml", "name: condensekit\nversion: 1.0.0-rc.10\n")
        archive.writestr("condensekit/desktop/plugin.js", "export default {}\n")
        archive.writestr("condensekit/dashboard/plugin_api.py", "router = None\n")
        archive.writestr("condensekit/pyproject.toml", '[project]\nversion = "1.0.0rc10"\n')
        if extra:
            archive.writestr(extra[0], extra[1])
    return buffer.getvalue()


def test_payload_validation_version_and_safe_extraction(tmp_path):
    with zipfile.ZipFile(io.BytesIO(payload_bytes())) as archive:
        assert installer._verify_archive(archive) == 4
        assert installer._payload_version(archive) == "1.0.0-rc.10"
        destination = tmp_path / "out"
        assert installer._extract_archive(archive, destination) == 4
        assert (destination / "plugin.yaml").read_text().startswith("name: condensekit")
        assert (destination / "desktop" / "plugin.js").is_file()
        with pytest.raises(installer.InstallerError):
            installer._extract_archive(archive, destination)  # non-empty destination is never replaced


def test_payload_rejects_traversal_missing_components_and_foreign_install_dirs(tmp_path):
    with zipfile.ZipFile(io.BytesIO(payload_bytes(("condensekit/../escape", "bad")))) as archive:
        with pytest.raises(installer.InstallerError, match="Unsafe path"):
            installer._verify_archive(archive)
    incomplete = io.BytesIO()
    with zipfile.ZipFile(incomplete, "w") as archive:
        archive.writestr("condensekit/plugin.yaml", "name: condensekit\n")
    with zipfile.ZipFile(incomplete) as archive:
        with pytest.raises(installer.InstallerError, match="incomplete"):
            installer._verify_archive(archive)
    plugin = tmp_path / "plugins" / "condensekit"
    plugin.mkdir(parents=True)
    (plugin / "plugin.yaml").write_text("name: condensekit\n")
    assert installer._is_condensekit_install(plugin) is True
    foreign = tmp_path / "plugins" / "other"
    foreign.mkdir()
    (foreign / "plugin.yaml").write_text("name: another-plugin\n")
    assert installer._is_condensekit_install(foreign) is False
