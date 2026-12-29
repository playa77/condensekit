import hashlib
import http.server
import os
import subprocess
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
INSTALL_SH = ROOT / "install.sh"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):  # noqa: ARG002
        pass


@pytest.fixture()
def release_mirror(tmp_path):
    assets = tmp_path / "assets"
    assets.mkdir()
    version = "9.9.9rc1"
    exe_name = f"condensekit-hermes-{version}-linux-x86_64"
    exe = assets / exe_name
    exe.write_text(
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "[ \"$1\" = install ]\n"
        "shift\n"
        "home=\"\"\n"
        "force=0\n"
        "while [ $# -gt 0 ]; do\n"
        "  case \"$1\" in --hermes-home) home=\"$2\"; shift 2;; --force) force=1; shift;; *) shift;; esac\n"
        "done\n"
        "[ -n \"$home\" ]\n"
        "mkdir -p \"$home/plugins/condensekit\"\n"
        "printf 'name: condensekit\\n' > \"$home/plugins/condensekit/plugin.yaml\"\n"
        "printf 'installed\\n'\n"
    )
    exe.chmod(0o755)
    digest = hashlib.sha256(exe.read_bytes()).hexdigest()
    (assets / "SHA256SUMS").write_text(f"{digest}  {exe_name}\n")
    handler = lambda *args, **kwargs: QuietHandler(*args, directory=str(assets), **kwargs)  # noqa: E731
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", assets, exe_name, digest
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def run_script(tmp_path, base_url, extra_env=None):
    env = dict(os.environ)
    env.update(
        {
            "CONDENSEKIT_VERSION": "v9.9.9-rc.1",
            "CONDENSEKIT_BASE_URL": base_url,
            "CONDENSEKIT_NO_ENABLE": "1",
            "HERMES_HOME": str(tmp_path / "hermes-home"),
        }
    )
    if extra_env:
        env.update(extra_env)
    return subprocess.run(
        ["bash", str(INSTALL_SH)],
        cwd=tmp_path,
        env=env,
        text=True,
        capture_output=True,
        timeout=30,
    )


def test_install_script_syntax():
    assert INSTALL_SH.is_file() and os.access(INSTALL_SH, os.X_OK)
    result = subprocess.run(["bash", "-n", str(INSTALL_SH)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_copy_paste_installer_downloads_verifies_and_installs(tmp_path, release_mirror):
    base_url, _assets, _name, digest = release_mirror
    result = run_script(tmp_path, base_url)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "Verified SHA-256" in result.stdout and digest in result.stdout
    assert (tmp_path / "hermes-home" / "plugins" / "condensekit" / "plugin.yaml").is_file()
    assert "Skipped automatic enable" in result.stdout


def test_checksum_mismatch_refuses_to_execute_installer(tmp_path, release_mirror):
    base_url, assets, name, _digest = release_mirror
    (assets / "SHA256SUMS").write_text(f"{'0' * 64}  {name}\n")
    result = run_script(tmp_path, base_url)
    assert result.returncode != 0
    assert "SHA-256 verification failed" in result.stderr
    assert not (tmp_path / "hermes-home" / "plugins" / "condensekit").exists()


def test_installer_invokes_hermes_plugins_enable_with_isolated_home(tmp_path, release_mirror):
    base_url, _assets, _name, _digest = release_mirror
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    log = tmp_path / "hermes-called.txt"
    fake_hermes = bin_dir / "hermes"
    fake_hermes.write_text(
        "#!/usr/bin/env bash\n"
        f"printf '%s|%s\\n' \"$HERMES_HOME\" \"$*\" > {str(log)!r}\n"
        "exit 0\n"
    )
    fake_hermes.chmod(0o755)
    env = {
        "CONDENSEKIT_NO_ENABLE": "0",
        "CONDENSEKIT_YES": "1",
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
    }
    result = run_script(tmp_path, base_url, env)
    assert result.returncode == 0, result.stdout + result.stderr
    called = log.read_text().strip()
    assert str(tmp_path / "hermes-home") in called
    assert "plugins enable condensekit --no-allow-tool-override" in called
    assert "enable the Condense desktop half" in result.stdout
