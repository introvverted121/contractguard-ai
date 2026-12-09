import logging

from app.security.log_filter import SecretRedactingFilter


def test_filter_masks_api_keys(caplog):
    logger = logging.getLogger("test_secret_filter")
    logger.setLevel(logging.WARNING)
    secret_filter = SecretRedactingFilter()
    logger.addFilter(secret_filter)
    try:
        logger.warning(
            "key=sk-abcdef1234567890XYZ header X-LLM-API-Key: sk-abcdef1234567890XYZ"
        )
        assert "sk-abcdef1234567890XYZ" not in caplog.text
        assert "sk-***" in caplog.text
    finally:
        logger.removeFilter(secret_filter)
