from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.api.deps import get_gateway
from app.core.llm import LLMGateway
from app.core.vision import extract_text
from app.security.log_filter import redact_secrets

router = APIRouter(prefix="/api/v1/parse", tags=["parse"])

MAX_FILES = 5
MAX_FILE_BYTES = 4 * 1024 * 1024
ALLOWED_MIMES = {"image/jpeg", "image/png", "image/webp"}


@router.post("/vision")
async def parse_vision(
    files: Annotated[list[UploadFile], File(...)],
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> dict[str, object]:
    """无状态接收合同扫描件/照片（最多 5 张，每张 ≤ 4MB），调用视觉模型逐字转录。"""
    try:
        if not gateway.has_vision:
            raise HTTPException(
                status_code=400,
                detail={"code": "vision_not_configured", "message": "未配置视觉模型，无法解析图片"},
            )
        if not files:
            raise HTTPException(
                status_code=400,
                detail={"code": "no_files", "message": "请至少上传一张合同图片"},
            )
        if len(files) > MAX_FILES:
            raise HTTPException(
                status_code=413,
                detail={"code": "too_many_files", "message": f"单次最多上传 {MAX_FILES} 张图片"},
            )

        images: list[tuple[bytes, str]] = []
        for f in files:
            mime = (f.content_type or "").lower()
            if mime not in ALLOWED_MIMES:
                raise HTTPException(
                    status_code=415,
                    detail={
                        "code": "unsupported_media_type",
                        "message": f"不支持的文件类型 `{mime or 'unknown'}`，仅支持 JPEG/PNG/WebP",
                    },
                )
            data = await f.read()
            if not data:
                raise HTTPException(
                    status_code=400,
                    detail={"code": "empty_file", "message": "上传的图片文件为空"},
                )
            if len(data) > MAX_FILE_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail={"code": "file_too_large", "message": "单张图片大小不得超过 4MB"},
                )
            images.append((data, mime))

        try:
            text, usage = await extract_text(images, gateway)
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail={
                    "code": "vision_upstream_error",
                    "message": redact_secrets(str(exc)),
                },
            ) from exc

        return {"text": text, "usage": usage.model_dump()}
    finally:
        await gateway.aclose()
