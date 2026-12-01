"""Public extension summary contract; no model startup or external authentication needed."""
import json
import unittest
from unittest import mock
from fastapi import HTTPException
from starlette.requests import Request
import api.app as api


def request(payload):
    raw = json.dumps(payload).encode()
    async def receive():
        return {"type": "http.request", "body": raw, "more_body": False}
    return Request({"type": "http", "method": "POST", "path": "/summary", "headers": [],
                    "client": ("summary-test", 1234)}, receive)


class SummaryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        api._fetch_hits.clear()
        self.auth = mock.patch.object(api, "AUTH_ENABLED", True)
        self.auth.start()
        self.addCleanup(self.auth.stop)
        self.addCleanup(api._fetch_hits.clear)

    async def test_guest_summary_has_only_public_check_fields(self):
        result = await api.policy_summary(request({"text": "We share your personal information with advertising partners. You can request deletion by emailing privacy@example.com."}))
        checks = result["summary"]["checks"]
        self.assertEqual(len(checks), 8)
        self.assertTrue(all(set(c) == {"id", "title", "tone"} for c in checks))
        self.assertNotIn("privacy@example.com", json.dumps(result))
        self.assertNotIn("steps", json.dumps(result))
        self.assertNotIn("fixes", result)

    async def test_detailed_report_still_requires_sign_in(self):
        with self.assertRaises(HTTPException) as error:
            await api.report_card(request({"text": "We collect your data."}))
        self.assertEqual(error.exception.status_code, 401)

    async def test_summary_is_bounded_and_rate_limited(self):
        with self.assertRaises(HTTPException) as empty:
            await api.policy_summary(request({"text": " "}))
        self.assertEqual(empty.exception.status_code, 400)
        with self.assertRaises(HTTPException) as oversized:
            await api.policy_summary(request({"text": "x" * api.GUEST_MAX_BYTES}))
        self.assertEqual(oversized.exception.status_code, 413)
        api._fetch_hits.clear()
        with mock.patch.object(api, "FETCHES_PER_HOUR", 1):
            await api.policy_summary(request({"text": "We collect data."}))
            with self.assertRaises(HTTPException) as limit:
                await api.policy_summary(request({"text": "We collect data."}))
        self.assertEqual(limit.exception.status_code, 429)

    async def test_link_read_is_public_even_when_guest_model_analysis_is_disabled(self):
        page = {"status": "ok", "text": "We collect your personal data.", "url": "https://example.com/privacy"}
        with mock.patch.object(api, "GUEST_PER_HOUR", 0), mock.patch.object(api, "read_policy", return_value=page):
            self.assertEqual(await api.fetch_policy(request({"url": page["url"]})), page)
            self.assertIn("summary", await api.policy_summary(request({"text": page["text"]})))
