from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def test_spa_fallback_serves_index(tmp_path: Path):
    static_dir = tmp_path / "static"
    static_dir.mkdir()
    (static_dir / "index.html").write_text("<html><body>CONTRACTGUARD_SPA</body></html>", "utf-8")
    samples_dir = static_dir / "samples"
    samples_dir.mkdir()
    (samples_dir / "demo.json").write_text('{"ok": true}', "utf-8")

    # 目录外放置敏感文件，验证路径穿越不会泄露
    (tmp_path / "secret.txt").write_text("TOP_SECRET", "utf-8")

    app = create_app(static_dir=static_dir)
    client = TestClient(app)

    r_root = client.get("/")
    assert r_root.status_code == 200
    assert "CONTRACTGUARD_SPA" in r_root.text

    r_eval = client.get("/eval")
    assert r_eval.status_code == 200
    assert "CONTRACTGUARD_SPA" in r_eval.text

    r_sample = client.get("/samples/demo.json")
    assert r_sample.status_code == 200
    assert r_sample.json() == {"ok": True}

    r_api = client.get("/api/v1/nope")
    assert r_api.status_code == 404

    r_trav = client.get("/../secret.txt")
    assert "TOP_SECRET" not in r_trav.text
