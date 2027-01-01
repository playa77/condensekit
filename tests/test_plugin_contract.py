import importlib.util
import json
from pathlib import Path

from tests.fakes import FakeDashboardServices

ROOT = Path(__file__).resolve().parent.parent


def test_unified_package_layout_and_manifest():
    manifest = json.loads((ROOT / "dashboard" / "manifest.json").read_text())
    assert manifest == {"name": "condensekit", "api": "plugin_api.py"}
    plugin = (ROOT / "plugin.yaml").read_text()
    assert "name: condensekit" in plugin and "version: 1.0.0-rc.10" in plugin
    assert "manifest_version: 2" in plugin
    assert 'requires_hermes: ">=1.1.0"' in plugin
    assert "config_schema:" in plugin
    assert "CONDENSEKIT_OPENROUTER_API_KEY" in plugin
    assert "CONDENSEKIT_OPENCODE_GO_API_KEY" in plugin
    assert "CONDENSEKIT_EXA_API_KEY" in plugin
    assert (ROOT / "desktop" / "plugin.js").is_file()
    assert (ROOT / "dashboard" / "plugin_api.py").is_file()
    assert not (ROOT / "package.json").exists()
    assert (ROOT / "scripts" / "package.json").is_file()
    # No compiled caches or runtime data may be required in the install tree.
    assert not any((ROOT / "desktop").glob("*.map"))


def test_dashboard_mount_export_backend_factory_without_legacy_router():
    path = ROOT / "dashboard" / "plugin_api.py"
    spec = importlib.util.spec_from_file_location("condensekit_dashboard_mount", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    assert not hasattr(module, "router")
    dashboard = FakeDashboardServices()
    router = module.dashboard_backend.build_router(dashboard)
    paths = {route.path for route in router.routes}
    assert "/bootstrap" in paths
    assert "/batch/run" in paths
    assert "/text/transform" in paths
    assert "/text/transform/{job_id}" in paths
    assert "/text/transform/{job_id}/cancel" in paths
    assert not any(path.startswith("/workdocs") for path in paths)
    assert not any(path.startswith("/quick") for path in paths)
    assert "/settings/reveal" not in paths


def test_sdk_agent_entry_declares_plugin():
    source = (ROOT / "__init__.py").read_text()
    assert "from hermes_sdk import Plugin" in source
    assert "plugin = Plugin()" in source
    assert "def register" not in source
