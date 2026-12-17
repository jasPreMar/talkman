"""Writing a preview of one component: what the model is asked, and what is kept of its reply."""

import pytest

from talkman.preview import (
    PREVIEW_SYSTEM,
    PreviewError,
    PreviewRequest,
    answer,
    extract_code,
    parse_request,
    render_request,
    write_preview,
)

SOURCE = "export function GitButton({ session }) {\n  return <button>{session.name}</button>;\n}\n"
RULES = 'This project is a Next.js app.\n- The second line is `"use client";`.'
USE = "    <main>\n      <GitButton session={session} host={host} />\n    </main>"


def request(**changes) -> PreviewRequest:
    fields = dict(
        path="src/components/GitButton.tsx",
        code=SOURCE,
        names=["GitButton"],
        import_path="../../../components/GitButton",
        rules=RULES,
        uses=[("src/app/page.tsx", USE)],
    )
    return PreviewRequest(**{**fields, **changes})


def test_the_model_is_given_the_source_the_import_the_framework_and_the_uses():
    text = render_request(request())
    assert '<component path="src/components/GitButton.tsx" names="GitButton">' in text
    assert SOURCE in text
    assert "<import-from>../../../components/GitButton</import-from>" in text
    assert RULES in text
    assert '<use file="src/app/page.tsx">' in text and USE in text


def test_a_first_attempt_mentions_no_earlier_one():
    text = render_request(request())
    assert "<attempt>" not in text and "<went-wrong>" not in text


def test_a_failed_attempt_is_shown_with_what_went_wrong():
    text = render_request(request(previous="export default () => <GitButton />;\n", error="session is undefined"))
    assert "<attempt>\nexport default () => <GitButton />;\n</attempt>" in text
    assert "<went-wrong>session is undefined</went-wrong>" in text


def test_a_reply_that_is_only_the_file_is_kept_as_it_is():
    assert extract_code('"use client";\nexport default () => null;') == '"use client";\nexport default () => null;\n'


def test_a_code_fence_around_the_file_is_dropped():
    assert extract_code('```tsx\n"use client";\nexport default () => null;\n```') == '"use client";\nexport default () => null;\n'


def test_words_around_a_fenced_file_are_dropped():
    reply = 'Here is the preview:\n\n```jsx\nexport default () => null;\n```\n\nIt shows the open state.'
    assert extract_code(reply) == "export default () => null;\n"


async def test_writing_asks_the_model_once_and_returns_the_file():
    asked: list[tuple[str, str]] = []

    async def complete(system: str, user: str) -> str:
        asked.append((system, user))
        return "```tsx\nexport default () => null;\n```"

    code = await write_preview(complete, request())
    assert code == "export default () => null;\n"
    assert asked == [(PREVIEW_SYSTEM, render_request(request()))]


async def test_a_reply_with_nothing_in_it_is_a_failure_not_an_empty_file():
    async def complete(system: str, user: str) -> str:
        return "  \n"

    with pytest.raises(PreviewError):
        await write_preview(complete, request())


def test_a_request_from_the_page_is_read():
    got = parse_request(
        {
            "t": "preview",
            "n": 3,
            "path": "src/components/GitButton.tsx",
            "code": SOURCE,
            "names": ["GitButton", 7],
            "importPath": "../../../components/GitButton",
            "rules": RULES,
            "uses": [{"file": "src/app/page.tsx", "text": USE}, {"file": 1}],
            "error": "boom",
        }
    )
    assert got == request(error="boom")


def test_a_request_missing_what_is_needed_is_refused():
    assert parse_request({"t": "preview", "path": "a.tsx", "code": SOURCE}) is None
    assert parse_request({"t": "preview", "importPath": "./a", "code": SOURCE}) is None
    assert parse_request({"t": "preview", "path": "a.tsx", "importPath": "./a", "code": ""}) is None


MESSAGE = {
    "t": "preview",
    "n": 4,
    "path": "src/components/GitButton.tsx",
    "code": SOURCE,
    "names": ["GitButton"],
    "importPath": "../../../components/GitButton",
    "rules": RULES,
    "uses": [],
}


async def test_the_page_is_answered_with_the_file_under_the_number_it_asked_with():
    async def complete(system: str, user: str) -> str:
        return "export default () => null;"

    assert await answer(MESSAGE, complete) == {"t": "preview", "n": 4, "code": "export default () => null;\n"}


async def test_an_incomplete_request_is_answered_with_why_not_left_hanging():
    async def complete(system: str, user: str) -> str:
        raise AssertionError("the model must not be asked")

    reply = await answer({"t": "preview", "n": 5, "path": "a.tsx"}, complete)
    assert reply["n"] == 5 and "code" not in reply and reply["error"]


async def test_a_model_that_fails_is_reported_in_words_the_designer_can_read():
    async def refused(system: str, user: str) -> str:
        raise RuntimeError("Error code: 429, LLM token/min rate limit exceeded")

    async def broke(system: str, user: str) -> str:
        raise RuntimeError("connection reset")

    limited = await answer(MESSAGE, refused)
    assert limited["n"] == 4 and "rate limited" in limited["error"] and "429" not in limited["error"]
    assert "connection reset" in (await answer(MESSAGE, broke))["error"]


async def test_used_up_credits_are_not_reported_as_a_limit_that_clears():
    async def refused(system: str, user: str) -> str:
        raise RuntimeError("Error code: 429, body=LLM token credit quota exceeded, category: MaxGatewayCredits")

    error = (await answer(MESSAGE, refused))["error"]
    assert "credits are used up" in error and "minute" not in error
