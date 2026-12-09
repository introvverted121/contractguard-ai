from app.core.llm import LLMGateway
from app.models import Usage

VISION_PROMPT = (
    "你是一名专业的合同文字转录员。请逐字完整转录图片中的合同文字：\n"
    "1. 严格保留原有条款编号、标题层级与换行格式；\n"
    "2. 若存在表格，请转换为标准 Markdown 表格；\n"
    "3. 严禁总结、改写、省略或自行脑补字迹；\n"
    "4. 对于模糊、遮挡或完全无法辨认的文字，请直接输出 `[无法辨认]`；\n"
    "5. 只输出转录后的合同正文，不要附带任何解释或开场白。"
)


async def extract_text(
    images: list[tuple[bytes, str]],
    gateway: LLMGateway,
) -> tuple[str, Usage]:
    """按页序调用视觉大模型逐字转录合同图片并以双换行拼接。"""
    if not images:
        raise ValueError("待转录图片列表不能为空")
    return await gateway.vision_extract(images, VISION_PROMPT)
