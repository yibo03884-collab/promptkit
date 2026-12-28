import pytest

RULE = "version 1\nfield id string required\nfield qty number required min 0"
REF = {"id":"W5235", "qty":84}


def test_receipt(check_reply):
    assert check_reply(RULE, '{"id":"W5235","qty":84}', expected=REF)["ok"]


@pytest.mark.parametrize(("text", "code"), [
    ('{"id":"W5235","qty":80}', "C017"),
    ('{"id":"W5235","qty":"84"}', "C004"),
    ('{"id":"W5235","qty":84,"qty":80}', "C013"),
    ('```json\n{"id":"W5235","qty":84}\n```', "C002"),
])
def test_rejections(check_reply, text, code):
    report = check_reply(RULE, text, expected=REF)
    assert not report["ok"]
    assert code in {d["code"] for d in report["diagnostics"] if d["severity"] == "error"}


def test_wrapper_is_a_policy_choice(check_reply):
    text = '```json\n{"id":"W5235","qty":84}\n```'
    assert check_reply(RULE, text, expected=REF, allow_wrappers=True)["ok"]
    assert not check_reply(RULE, text.replace("84", "80"), expected=REF, allow_wrappers=True)["ok"]
