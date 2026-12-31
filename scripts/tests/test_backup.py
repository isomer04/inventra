"""Tests for scripts/backup.sh, with a fake `docker` on the PATH instead of a real database."""

import gzip
import os
import stat
import subprocess
from pathlib import Path

SCRIPT = Path(__file__).parent.parent / "backup.sh"

FAKE_DOCKER = """#!/usr/bin/env bash
for i in $(seq 1 400); do echo "INSERT INTO t VALUES ($i, '$RANDOM$RANDOM$RANDOM');"; done
exit "${FAKE_DUMP_EXIT:-0}"
"""


def run_backup(tmp_path: Path, dump_exit: int) -> tuple[subprocess.CompletedProcess, Path]:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(FAKE_DOCKER, encoding="utf-8")
    docker.chmod(0o755)
    backup_dir = tmp_path / "backups"
    result = subprocess.run(
        ["bash", str(SCRIPT)],
        env={
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "MYSQL_DATABASE": "inventra",
            "BACKUP_PASSWORD": "not-a-real-password",
            "BACKUP_DIR": str(backup_dir),
            "FAKE_DUMP_EXIT": str(dump_exit),
        },
        capture_output=True,
        text=True,
        check=False,
    )
    return result, backup_dir


def test_failed_dump_leaves_no_file_behind(tmp_path: Path) -> None:
    # Half a dump is still a valid gzip file, so restore.sh would have accepted it.
    result, backup_dir = run_backup(tmp_path, dump_exit=3)

    assert result.returncode != 0
    assert list(backup_dir.iterdir()) == []


def test_good_dump_is_complete_and_private(tmp_path: Path) -> None:
    result, backup_dir = run_backup(tmp_path, dump_exit=0)

    assert result.returncode == 0, result.stderr
    [dump] = backup_dir.iterdir()
    assert dump.name.startswith("inventra-") and dump.name.endswith(".sql.gz")
    assert len(gzip.decompress(dump.read_bytes()).splitlines()) == 400
    assert stat.S_IMODE(dump.stat().st_mode) == 0o600


def test_old_dumps_and_leftover_partials_are_pruned(tmp_path: Path) -> None:
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir()
    old = [
        backup_dir / "inventra-20200101T000000Z.sql.gz",
        backup_dir / "inventra-20200102T000000Z.sql.gz.partial",
    ]
    for file in old:
        file.touch()
        os.utime(file, (0, 0))

    result, _ = run_backup(tmp_path, dump_exit=0)

    assert result.returncode == 0, result.stderr
    assert not any(file.exists() for file in old)
    assert len(list(backup_dir.iterdir())) == 1
