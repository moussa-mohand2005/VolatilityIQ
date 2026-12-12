from volatilityiq.storage import atomic


def test_retries_a_transient_windows_file_sharing_violation(tmp_path, monkeypatch):
    source, target = tmp_path / "temporary", tmp_path / "published"
    source.write_text("new", encoding="utf-8")
    target.write_text("old", encoding="utf-8")
    original = atomic.os.replace
    calls = []

    def replace(src, dst):
        calls.append((src, dst))
        if len(calls) == 1:
            error = PermissionError("sharing violation")
            error.winerror = 32
            raise error
        original(src, dst)

    monkeypatch.setattr(atomic.os, "replace", replace)
    atomic.replace_file(source, target)
    assert len(calls) == 2
    assert target.read_text(encoding="utf-8") == "new"
