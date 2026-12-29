import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_unified_package_layout_and_manifest():
    manifest = json.loads((ROOT / "dashboard" / "manifest.json").read_text())
    assert manifest == {"name": "condensekit", "api": "plugin_api.py"}
    plugin = (ROOT / "plugin.yaml").read_text()
    assert "name: condensekit" in plugin and "version: 1.0.0-rc.2" in plugin
    assert (ROOT / "desktop" / "plugin.js").is_file()
    assert (ROOT / "dashboard" / "plugin_api.py").is_file()
    # No compiled caches or runtime data may be required in the install tree.
    assert not any((ROOT / "desktop").glob("*.map"))


def test_dashboard_mount_import_exports_fastapi_router():
    path = ROOT / "dashboard" / "plugin_api.py"
    spec = importlib.util.spec_from_file_location("condensekit_dashboard_mount", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    paths = {route.path for route in module.router.routes}
    assert "/bootstrap" in paths
    assert "/batch/run" in paths
    assert "/workdocs/{doc_id}/transform" in paths
    assert "/settings/reveal" in paths
