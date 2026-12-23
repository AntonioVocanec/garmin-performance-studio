from __future__ import annotations

import base64
import asyncio
import copy
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import server as core
from app import BloodLabAnalysis, analyze_blood_lab_report
from starlette.requests import Request


SAMPLE_ANALYSIS = {
    "reportDate": "2026-11-02",
    "laboratory": "Primjer laboratorija",
    "overview": "Primjer objašnjenja prema rasponu na nalazu.",
    "documents": [{"documentNumber": 1, "reportDate": "2026-11-02", "laboratory": "Primjer laboratorija", "note": "Krvna slika."}],
    "results": [
        {
            "testName": "Hemoglobin",
            "category": "Krvna slika",
            "valueText": "142",
            "numericValue": 142,
            "unit": "g/L",
            "referenceRange": "120–160 g/L",
            "labFlag": None,
            "interpretation": "Vrijednost je unutar raspona navedenog na ovom nalazu.",
            "confidence": "high",
            "pageNumber": 1,
            "needsReview": False,
            "sourceDocument": 1,
            "reportDate": "2026-11-02",
            "laboratory": "Primjer laboratorija",
        }
    ],
    "questionsForClinician": [],
    "explicitAlerts": [],
    "limitations": "Provjeri prijepis prema izvornom dokumentu.",
}


class BloodLabReportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory(prefix="blood-lab-test-")
        self.original_archive = core.ARCHIVE_PATH
        self.original_backups = core.BACKUP_DIR
        self.original_ready = core._archive_schema_ready
        root = Path(self.temp_dir.name)
        core.ARCHIVE_PATH = root / "archive.sqlite3"
        core.BACKUP_DIR = root / "backups"
        core._archive_schema_ready = False

    def tearDown(self) -> None:
        core.ARCHIVE_PATH = self.original_archive
        core.BACKUP_DIR = self.original_backups
        core._archive_schema_ready = self.original_ready
        self.temp_dir.cleanup()

    def _assert_unreadable_archive_is_not_success(self, mixed):
        from app import get_blood_lab_reports
        from fastapi import HTTPException
        self.assertEqual(get_blood_lab_reports()["reports"], [])
        broken = "ab" * 16
        fragment = '{"synthetic_private_marker":'
        rows = lambda db: db.execute("SELECT report_id,analysis_json,created_at FROM blood_lab_reports ORDER BY report_id").fetchall()
        good = core.save_blood_lab_report(SAMPLE_ANALYSIS) if mixed else None
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as db:
            db.execute("INSERT INTO blood_lab_reports(report_id,analysis_json,created_at) VALUES(?,?,?)",
                       (broken, fragment, "2026-03-16T00:00:00Z"))
            db.commit()
            before = rows(db)
            with self.assertRaises(HTTPException) as caught:
                get_blood_lab_reports()
            self.assertEqual(caught.exception.status_code, 500)
            self.assertNotIn("synthetic_private_marker", caught.exception.detail)
            self.assertEqual(rows(db), before)
            db.execute("DELETE FROM blood_lab_reports WHERE report_id=?", (broken,))
            db.commit()
        self.assertEqual(get_blood_lab_reports()["reports"], [good] if good else [])
        if good:
            self.assertTrue(core.delete_blood_lab_report(good["id"]))

    def test_unreadable_only_report_is_not_reported_as_empty(self):
        self._assert_unreadable_archive_is_not_success(False)

    def test_readable_and_unreadable_reports_are_not_reported_as_complete(self):
        self._assert_unreadable_archive_is_not_success(True)

    def test_analysis_may_return_no_readings_but_save_rejects_it(self):
        from app import save_blood_lab_report as store
        from fastapi import HTTPException
        doc = copy.deepcopy(SAMPLE_ANALYSIS)
        doc["results"] = []
        self.assertEqual(BloodLabAnalysis.model_validate(doc).results, [])
        good = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        for documents in (doc["documents"], []):
            value = BloodLabAnalysis.model_validate({**doc, "documents": documents})
            with self.subTest(documents=len(documents)):
                with self.assertRaises(HTTPException) as caught:
                    store(value)
                self.assertEqual(caught.exception.status_code, 422)
                self.assertEqual(core.read_blood_lab_reports(), [good])

    def test_saves_and_deletes_only_the_structured_report(self) -> None:
        saved = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        self.assertEqual(saved["analysis"], SAMPLE_ANALYSIS)
        self.assertEqual(core.read_blood_lab_reports(), [saved])
        backup_path = core.backup_archive()
        self.assertTrue(core.delete_blood_lab_report(saved["id"]))
        self.assertEqual(core.read_blood_lab_reports(), [])
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM blood_lab_reports").fetchone()[0], 0)
        with closing(sqlite3.connect(backup_path)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM blood_lab_reports").fetchone()[0], 0)

    def test_delete_is_retryable_after_a_backup_refuses_the_write(self) -> None:
        target = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        sibling = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        first, second = core.backup_archive(), core.backup_archive()
        with closing(sqlite3.connect(first)) as a, closing(sqlite3.connect(second)) as b:
            b.execute("CREATE TRIGGER refuse_delete BEFORE DELETE ON blood_lab_reports "
                      "BEGIN SELECT RAISE(ABORT, 'temporary failure'); END")
            # Force the failing backup to be visited after the first has committed.
            with patch.object(Path, "glob", return_value=[first, second]):
                with self.assertRaises(sqlite3.IntegrityError):
                    core.delete_blood_lab_report(target["id"])
            self.assertCountEqual(core.read_blood_lab_reports(), [target, sibling])
            query = "SELECT report_id FROM blood_lab_reports"
            self.assertEqual(a.execute(query).fetchall(), [(sibling["id"],)])
            self.assertCountEqual(b.execute(query).fetchall(), [(target["id"],), (sibling["id"],)])
            b.execute("DROP TRIGGER refuse_delete")
            self.assertTrue(core.delete_blood_lab_report(target["id"]))
            self.assertEqual(core.read_blood_lab_reports(), [sibling])
            for db in (a, b):
                self.assertEqual(db.execute(query).fetchall(), [(sibling["id"],)])

    def test_uses_ephemeral_structured_responses_pdf_input(self) -> None:
        response_bytes = json.dumps({
            "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(SAMPLE_ANALYSIS)}]}]
        }).encode("utf-8")
        captured = {}

        def fake_urlopen(request, timeout):
            captured["request"] = request
            captured["timeout"] = timeout
            return BytesIO(response_bytes)

        with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "urlopen", fake_urlopen):
            result = core.analyze_blood_lab_pdf(b"%PDF-1.7\nsynthetic")

        self.assertEqual(result, SAMPLE_ANALYSIS)
        self.assertEqual(captured["request"].full_url, "https://api.openai.com/v1/responses")
        self.assertEqual(captured["request"].get_header("Authorization"), "Bearer test-key")
        body = json.loads(captured["request"].data)
        self.assertIs(body["store"], False)
        self.assertEqual(body["text"]["format"]["type"], "json_schema")
        self.assertTrue(body["text"]["format"]["strict"])
        self.assertNotIn("tools", body)
        file_input = next(item for item in body["input"][0]["content"] if item["type"] == "input_file")
        self.assertEqual(file_input["type"], "input_file")
        self.assertEqual(file_input["filename"], "laboratorijski-nalaz-1.pdf")
        self.assertEqual(base64.b64decode(file_input["file_data"].split(",", 1)[1]), b"%PDF-1.7\nsynthetic")

    def test_does_not_call_provider_without_key_or_for_invalid_pdf(self) -> None:
        with patch.object(core, "OPENAI_API_KEY", ""):
            with self.assertRaisesRegex(core.LabAnalysisError, "nije konfigurirana"):
                core.analyze_blood_lab_pdf(b"%PDF-1.7")

        with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "urlopen") as provider:
            with self.assertRaisesRegex(core.LabUploadError, "PDF zaglavlje"):
                core.analyze_blood_lab_pdf(b"not a pdf")
            provider.assert_not_called()

    def test_combines_pdf_inputs_without_collapsing_distinct_measurements(self) -> None:
        analysis = copy.deepcopy(SAMPLE_ANALYSIS)
        analysis["reportDate"] = None
        analysis["laboratory"] = None
        analysis["documents"].append({"documentNumber": 2, "reportDate": "2026-11-03", "laboratory": "Drugi laboratorij", "note": "Kontrolni nalaz."})
        second = dict(analysis["results"][0], sourceDocument=2, reportDate="2026-11-03", laboratory="Drugi laboratorij", valueText="140", numericValue=140)
        analysis["results"].append(second)
        response = json.dumps({"output_text": json.dumps(analysis)}).encode()
        documents = [b"%PDF-1.7 first", b"%PDF-1.7 second"]
        with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "urlopen", return_value=BytesIO(response)) as provider:
            result = core.analyze_blood_lab_pdfs(documents)
        self.assertEqual(result["results"], analysis["results"])
        provider.assert_called_once()
        body = json.loads(provider.call_args.args[0].data)
        files = [item for item in body["input"][0]["content"] if item["type"] == "input_file"]
        self.assertEqual([base64.b64decode(item["file_data"].split(",", 1)[1]) for item in files], documents)
        self.assertEqual([item["filename"] for item in files], ["laboratorijski-nalaz-1.pdf", "laboratorijski-nalaz-2.pdf"])
        self.assertIs(body["store"], False)
        saved = core.save_blood_lab_report(result)
        self.assertEqual(core.read_blood_lab_reports()[0]["analysis"]["documents"], analysis["documents"])
        self.assertTrue(core.delete_blood_lab_report(saved["id"]))

    def test_rejects_missing_or_invalid_result_provenance(self) -> None:
        for mutation in ("missing-document", "unknown-source"):
            analysis = copy.deepcopy(SAMPLE_ANALYSIS)
            if mutation == "missing-document":
                analysis["documents"] = []
            else:
                analysis["results"][0]["sourceDocument"] = 2
            response = json.dumps({"output_text": json.dumps(analysis)}).encode()
            with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "urlopen", return_value=BytesIO(response)):
                with self.assertRaises(core.LabAnalysisError):
                    core.analyze_blood_lab_pdfs([b"%PDF-1.7 test"])

    def test_decodes_batch_and_enforces_upload_limits_before_provider_call(self) -> None:
        pdf = b"%PDF-1.7 test"
        body = json.dumps({"files": [{"data": base64.b64encode(pdf).decode()} for _ in range(2)]}).encode()
        self.assertEqual(core.decode_blood_lab_upload("application/json", body), [pdf, pdf])
        self.assertEqual(core.decode_blood_lab_upload("application/pdf", pdf), [pdf])
        for payload in ({"files": []}, {"files": [{"data": "invalid base64!"}]}, {"files": [{"data": ""}]}, {"files": [{}] * 11}):
            with self.assertRaises(core.LabUploadError):
                core.decode_blood_lab_upload("application/json", json.dumps(payload).encode())
        with patch.object(core, "MAX_LAB_PDF_BYTES", 10):
            with self.assertRaisesRegex(core.LabUploadError, "15 MB"):
                core.validate_blood_lab_pdfs([pdf])
        with patch.object(core, "MAX_LAB_TOTAL_PDF_BYTES", len(pdf)):
            with self.assertRaisesRegex(core.LabUploadError, "30 MB"):
                core.validate_blood_lab_pdfs([pdf, pdf])

    def test_interrupted_upload_never_starts_analysis_or_changes_archive(self):
        from starlette.requests import ClientDisconnect
        prior = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        chunks = iter([{"type": "http.request", "body": b"%PDF-1.7 partial", "more_body": True},
                       {"type": "http.disconnect"}])
        async def receive():
            return next(chunks)
        request = Request({"type": "http", "headers": [(b"content-type", b"application/pdf")]}, receive)
        with patch.object(core, "OPENAI_API_KEY", "synthetic"), patch.object(core, "analyze_blood_lab_pdfs") as analyze:
            with self.assertRaises(ClientDisconnect):
                asyncio.run(analyze_blood_lab_report(request, "true"))
            analyze.assert_not_called()
        self.assertEqual(core.read_blood_lab_reports(), [prior])

    def test_cancelled_request_does_not_leave_finished_analysis_permanently_checking(self):
        import threading
        import app
        started, release = threading.Event(), threading.Event()
        async def receive():
            return {"type": "http.request", "body": b"%PDF-1.7 synthetic", "more_body": False}
        def analyze(documents):
            self.assertEqual(len(documents), 1)
            started.set()
            if not release.wait(5):
                raise AssertionError("Synthetic gate was not released")
            return SAMPLE_ANALYSIS
        async def interrupt():
            task = asyncio.create_task(analyze_blood_lab_report(Request(
                {"type": "http", "headers": [(b"content-type", b"application/pdf")]}, receive), "true"))
            try:
                self.assertTrue(await asyncio.to_thread(started.wait, 5))
                self.assertEqual(app._read_lab_ai_status()["state"], "checking")
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
            finally:
                release.set()
        prior = core.save_blood_lab_report(SAMPLE_ANALYSIS)
        with patch.object(core, "OPENAI_API_KEY", "synthetic"), patch.object(core, "analyze_blood_lab_pdfs", side_effect=analyze) as analyzer, patch.object(app, "_lab_ai_last_status", {}):
            asyncio.run(interrupt())  # waits for the executor to shut down before checking its final state
            self.assertEqual(app._read_lab_ai_status()["state"], "success")
            self.assertEqual(analyzer.call_count, 1)
        self.assertEqual(core.read_blood_lab_reports(), [prior])

    def test_older_completion_cannot_replace_newer_in_progress_status(self):
        import app
        import threading
        first, second = b"%PDF-1.7 first", b"%PDF-1.7 second"
        entered = {pdf: threading.Event() for pdf in (first, second)}
        gates = {pdf: threading.Event() for pdf in (first, second)}
        def analyze(documents):
            pdf = bytes(documents[0])
            entered[pdf].set()
            if not gates[pdf].wait(5):
                raise AssertionError("Synthetic gate was not released")
            return SAMPLE_ANALYSIS
        def submit(pdf):
            async def receive():
                return {"type": "http.request", "body": pdf, "more_body": False}
            return asyncio.create_task(analyze_blood_lab_report(Request(
                {"type": "http", "headers": [(b"content-type", b"application/pdf")]}, receive), "true"))
        async def overlap():
            a = submit(first)
            try:
                self.assertTrue(await asyncio.to_thread(entered[first].wait, 5))
                b = submit(second)
                self.assertTrue(await asyncio.to_thread(entered[second].wait, 5))
                gates[first].set()
                self.assertTrue((await a)["ok"])
                self.assertEqual(app._read_lab_ai_status()["state"], "checking")
                gates[second].set()
                self.assertTrue((await b)["ok"])
                self.assertEqual(app._read_lab_ai_status()["state"], "success")
            finally:
                for gate in gates.values():
                    gate.set()
        with patch.object(core, "OPENAI_API_KEY", "synthetic"), patch.object(core, "analyze_blood_lab_pdfs", side_effect=analyze), patch.object(app, "_lab_ai_last_status", {}):
            asyncio.run(overlap())
        self.assertEqual(core.read_blood_lab_reports(), [])

    def test_batch_endpoint_and_old_archives_remain_compatible(self) -> None:
        body = json.dumps({"files": [{"data": base64.b64encode(b"%PDF-1.7 test").decode()}]}).encode()
        async def receive():
            return {"type": "http.request", "body": body, "more_body": False}
        request = Request({"type": "http", "headers": [(b"content-type", b"application/json")]}, receive)
        with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "analyze_blood_lab_pdfs", return_value=SAMPLE_ANALYSIS) as analyzer:
            response = asyncio.run(analyze_blood_lab_report(request, "true"))
        analyzer.assert_called_once_with([b"%PDF-1.7 test"])
        self.assertEqual(response["analysis"], SAMPLE_ANALYSIS)
        legacy = copy.deepcopy(SAMPLE_ANALYSIS)
        del legacy["documents"]
        for key in ("sourceDocument", "reportDate", "laboratory"):
            del legacy["results"][0][key]
        self.assertEqual(BloodLabAnalysis.model_validate(legacy).documents, [])

    def test_explains_exhausted_credits_instead_of_suggesting_a_temporary_retry(self) -> None:
        error = HTTPError("https://api.openai.com/v1/responses", 429, "Too Many Requests", {}, BytesIO(json.dumps({"error": {"code": "credit_balance_exhausted", "type": "insufficient_quota"}}).encode()))
        self.addCleanup(error.close)
        with patch.object(core, "OPENAI_API_KEY", "test-key"), patch.object(core, "urlopen", side_effect=error):
            with self.assertRaisesRegex(core.LabAnalysisError, "Dodaj kredite"):
                core.analyze_blood_lab_pdfs([b"%PDF-1.7 test"])



    def test_row_revision_conflict_is_atomic_and_legacy_rows_start_at_zero(self) -> None:
        from app import BloodLabCorrectionInput, correct_blood_lab_result
        from fastapi import HTTPException
        data = copy.deepcopy(SAMPLE_ANALYSIS)
        data["results"].append(copy.deepcopy(data["results"][0]))
        rid = core.save_blood_lab_report(data)["id"]
        call = lambda idx, **kw: correct_blood_lab_result(rid, idx, BloodLabCorrectionInput.model_validate(kw))
        # Existing callers without a revision may correct untouched legacy rows.
        first = call(0, valueText="143", numericValue=143)["report"]["analysis"]["results"][0]
        self.assertEqual(first["rowRevision"], 1)
        before = core.read_blood_lab_reports()
        for kwargs in ({"confirmAgainstOriginal": True}, {"expectedRevision": 0, "valueText": "144"}):
            with self.assertRaises(HTTPException) as exc:
                call(0, **kwargs)
            self.assertEqual(exc.exception.status_code, 409)
            self.assertEqual(core.read_blood_lab_reports(), before)
        # A changed neighbouring row does not invalidate this one.
        self.assertTrue(call(1, expectedRevision=0, confirmAgainstOriginal=True)["report"]["analysis"]["results"][1]["userVerified"])
        confirmed = call(0, expectedRevision=1, confirmAgainstOriginal=True)["report"]["analysis"]["results"][0]
        self.assertEqual(confirmed["rowRevision"], 2)
        again = call(0, expectedRevision=2, confirmAgainstOriginal=True)["report"]["analysis"]["results"][0]
        self.assertEqual(confirmed, again)

    def test_two_simultaneous_result_edits_only_one_wins(self) -> None:
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        rid = core.save_blood_lab_report(copy.deepcopy(SAMPLE_ANALYSIS))["id"]
        gate = Barrier(2)
        def edit(value):
            gate.wait(timeout=10)
            try:
                core.update_blood_lab_result(rid, 0, {"valueText": str(value), "numericValue": value}, expected_revision=0)
                return "saved"
            except core.BloodLabRevisionConflict:
                return "conflict"
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(edit, (143,144)))
        self.assertCountEqual(outcomes, ["saved","conflict"])
        row = core.read_blood_lab_reports()[0]["analysis"]["results"][0]
        self.assertEqual(row["rowRevision"], 1)
        self.assertEqual(len(row["correctionHistory"]), 1)
        self.assertIn(row["numericValue"], (143,144))

    def test_submit_retry_uses_durable_original_intent_after_archive_edits(self):
        from app import save_blood_lab_report as route
        from fastapi import HTTPException
        from uuid import uuid4
        op = uuid4().hex
        original = BloodLabAnalysis.model_validate(SAMPLE_ANALYSIS)
        first = route(original, op)["report"]
        self.assertEqual(first["id"], op)
        changed = core.update_blood_lab_result(op, 0, {"valueText": "143", "numericValue": 143}, expected_revision=0)
        # Re-open the on-disk database and go through initialization again, without any memory cache.
        core._archive_schema_ready = False
        replay = route(original, op)["report"]
        self.assertEqual(changed, replay)
        self.assertEqual(replay, core.read_blood_lab_reports()[0])
        self.assertNotIn("_studioInitialSaveHash", replay["analysis"])
        modified = original.model_copy(update={"overview": "different original"})
        with self.assertRaises(HTTPException) as caught:
            route(modified, op)
        self.assertEqual(caught.exception.status_code, 409)
        self.assertEqual([changed], core.read_blood_lab_reports())
        for wrong in ("", "user-supplied label", "a" * 33):
            with self.assertRaises(HTTPException) as caught:
                route(original, wrong)
            self.assertEqual(caught.exception.status_code, 400)
        self.assertTrue(core.delete_blood_lab_report(op))
        self.assertEqual(core.read_blood_lab_reports(), [])

    def test_separate_deliberate_equal_drafts_and_headerless_legacy_saves(self):
        from app import save_blood_lab_report as route
        from uuid import uuid4
        doc = BloodLabAnalysis.model_validate(SAMPLE_ANALYSIS)
        first, second = uuid4().hex, uuid4().hex
        ids = [route(doc, op)["report"]["id"] for op in (first, first, second, None, None)]
        self.assertEqual(ids[:3], [first, first, second])
        self.assertEqual(len(set(ids)), 4)
        self.assertEqual(len(core.read_blood_lab_reports()), 4)
        before = core.read_blood_lab_reports()
        with self.assertRaises(core.BloodLabSaveConflict):
            core.save_blood_lab_report(SAMPLE_ANALYSIS, ids[-1])
        self.assertEqual(before, core.read_blood_lab_reports())

    def test_concurrent_same_and_different_payloads_are_atomic(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from uuid import uuid4
        for distinct in (False, True):
            barrier, operation = Barrier(2), uuid4().hex
            def submit(index):
                body = copy.deepcopy(SAMPLE_ANALYSIS)
                if distinct:
                    body["overview"] = f"synthetic alternative {index}"
                barrier.wait(timeout=10)
                try:
                    return core.save_blood_lab_report(body, operation)["id"]
                except core.BloodLabSaveConflict:
                    return "conflict"
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(submit, [0, 1]))
            self.assertCountEqual(results, [operation, "conflict" if distinct else operation])
            self.assertEqual(len(core.read_blood_lab_reports()), 1)
            self.assertTrue(core.delete_blood_lab_report(operation))


if __name__ == "__main__":
    unittest.main()
