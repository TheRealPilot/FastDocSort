"""Claude vision classifier: is this document a pay stub?"""
from __future__ import annotations

import base64
from functools import lru_cache

from anthropic import Anthropic

MODEL = "claude-sonnet-4-6"

SYSTEM_PROMPT = """You classify uploaded financial documents. You will be shown a single image of one document.

Your job has two parts:

1. Decide whether the document is a PAY STUB (also called a paycheck stub, earnings \
statement, or wage statement). A pay stub typically shows ALL or MOST of: employer name, \
employee name, a specific pay period (start and end dates), a check / pay date, gross \
earnings, itemized deductions (federal/state tax, FICA, benefits), net pay, and YTD totals.

   Documents that are NOT pay stubs include (non-exhaustive): W-2, W-4, 1099 and other \
annual tax forms; bank or brokerage statements; tax returns (1040, schedules); offer letters \
or employment verification letters (VOE); voided checks; ID documents; credit reports; \
utility bills; balance sheets; profit/loss statements; direct deposit authorization forms.

2. If — and only if — the document IS a pay stub, extract the PAY DATE (also called \
"check date", "issue date", "pay date", or "advice date"). This is the date the funds were \
or will be disbursed to the employee. It is NOT the pay-period start, NOT the pay-period \
end, and NOT the date the stub was printed. If the document only shows a pay period and no \
explicit pay date, fall back to the pay-period end date.

Format the pay date as ISO 8601 (YYYY-MM-DD). If the document is not a pay stub, set \
payDate to null.

Always call the `report_classification` tool with your decision. If the image is unreadable, \
set isPaystub to false, confidence to "low", payDate to null, and explain in `reason`."""

TOOL = {
    "name": "report_classification",
    "description": "Report your classification of the document.",
    "input_schema": {
        "type": "object",
        "properties": {
            "isPaystub": {
                "type": "boolean",
                "description": "True if and only if the document is a pay stub.",
            },
            "confidence": {
                "type": "string",
                "enum": ["high", "medium", "low"],
            },
            "documentType": {
                "type": "string",
                "description": (
                    "Best guess of what the document actually is "
                    "(e.g. 'pay stub', 'W-2', 'bank statement', 'offer letter', 'unknown')."
                ),
            },
            "reason": {
                "type": "string",
                "description": "One short sentence explaining the classification.",
            },
            "payDate": {
                "type": ["string", "null"],
                "description": (
                    "Pay date / check date in ISO 8601 (YYYY-MM-DD). "
                    "Null if the document is not a pay stub or no date is legible."
                ),
            },
        },
        "required": ["isPaystub", "confidence", "documentType", "reason", "payDate"],
    },
}


@lru_cache(maxsize=1)
def _client() -> Anthropic:
    return Anthropic()


def classify(image_png: bytes) -> dict:
    b64 = base64.standard_b64encode(image_png).decode()
    resp = _client().messages.create(
        model=MODEL,
        max_tokens=512,
        system=[
            {
                "type": "text",
                "text": SYSTEM_PROMPT,
                "cache_control": {"type": "ephemeral"},
            }
        ],
        tools=[{**TOOL, "cache_control": {"type": "ephemeral"}}],
        tool_choice={"type": "tool", "name": "report_classification"},
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": b64,
                        },
                    }
                ],
            }
        ],
    )

    for block in resp.content:
        if getattr(block, "type", None) == "tool_use" and block.name == "report_classification":
            return dict(block.input)

    raise RuntimeError("Model did not return a classification tool call")
