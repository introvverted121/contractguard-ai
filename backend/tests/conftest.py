import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def client() -> TestClient:
    """提供无外部依赖的 FastAPI 测试客户端。"""
    return TestClient(create_app())
