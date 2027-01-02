import io
import json
from datetime import date, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from fastapi import HTTPException, Request, Response
from pydantic import ValidationError

from studio_analytics import sleep_ai as ai


class SleepInterpretationTests(unittest.TestCase):
    def setUp(self):
        self.core = SimpleNamespace(LOCAL_TZ=timezone.utc, OPENAI_LAB_MODEL='test', OPENAI_API_KEY='dummy')
        self.scope = ('a' * 64, 'b' * 64)
        self.directory = Path(self.enterContext(TemporaryDirectory()))
        self.core.garmin_mcp_source = SimpleNamespace(client=object())
        self.enterContext(patch.object(ai.retention, 'root', return_value=self.directory))
        self.verified = self.enterContext(patch.object(ai.mcp_rich_passive, 'verified_scope', return_value=self.scope))
        self.report = dict(date='2025-11-15', note='private', history=[{'id': 'private'}],
                           summary=dict(score=81, totalSeconds=30000, deepSeconds=3900, averageSpO2=97,
                                        displayName='private', interval=dict(startAt=10_000, endAt=30010000)),
                           details=dict(factors={'totalDuration': 'GOOD', 'note': 'private'},
                                        metrics=dict(awakeCount=0, avgOvernightHrv=65, hrvStatus='BALANCED', id=18),
                                        need=dict(actual=490, date='private'), nextNeed=dict(actual=480, trainingFeedback='NO_CHANGE'),
                                        naps=[dict(seconds=330, startAt=42_000, note='private')],
                                        alignment=dict(status='ALIGNED', lastSleepMidpointMins=240),
                                        timeline=dict(startAt=10_000, endAt=30010000, id='private',
                                                      heartRate=[[11_000, 52]], oxygen=[[13_000, 95]],
                                                      levels=[[10_000, 100_000, 0], [100_000, 126_000, 1]])))
        self.output = dict(overview='Ocjena 81.', phases='Ima dubokog sna.', nextStep='Prati svoj ritam.', limits='Procjena.')
        self.payload = dict(status='completed', output=[{'type': 'message', 'content': [
            {'type': 'output_text', 'text': json.dumps(self.output)}]}])
        self.network = self.enterContext(patch.object(ai, 'build_opener'))
        self.open = self.network.return_value.open

    def preview(self):
        return ai.interpret(self.core, self.report, None, scope=self.scope)

    def test_preview_includes_only_approved_data_and_preserves_zero(self):
        result = self.preview()
        self.network.assert_not_called()
        for private in ('private', '2025-11-15', 'displayName', 'note', 'history', 'startAt', 'endAt', '"id"'):
            self.assertNotIn(private, result['content'])
        data = json.loads(result['content'])
        self.assertEqual(data['metrics']['awakeCount'], 0)
        self.assertEqual(data['timelineSeconds']['levels'], [[0, 90, 0], [90, 116, 1]])
        self.assertEqual(data['timelineSeconds']['oxygen'], [[3, 95]])
        self.assertEqual(data['coachForThisNight']['actual'], 490)
        self.assertEqual(data['coachForNextNight']['trainingFeedback'], 'NO_CHANGE')
        self.assertEqual(data['alignment']['status'], 'ALIGNED')
        self.assertEqual(data['naps'], [{'seconds': 330, 'start': '00:00'}])
        self.assertEqual(data['factors'], {'totalDuration': 'GOOD'})

    def test_only_confirmed_content_sent_once_without_remote_storage(self):
        preview = self.preview()
        self.open.return_value = io.BytesIO(json.dumps(self.payload).encode())
        answer = ai.interpret(self.core, self.report, preview['approval'], scope=self.scope)
        self.open.assert_called_once()
        request = self.open.call_args.args[0]
        self.assertEqual(request.full_url, 'https://api.openai.com/v1/responses')
        body = json.loads(request.data)
        self.assertIs(body['store'], False)
        self.assertNotIn('private', request.data.decode())
        self.assertEqual(body['input'], preview['content'])
        self.assertEqual(answer['analysis'], self.output)
        self.assertNotIn('content', answer)

    def test_refuse_different_night_measurements_or_model(self):
        token = self.preview()['approval']
        for target, key, new in [(self.report, 'date', '2025-11-16'),
                                 (self.report['summary'], 'score', 77),
                                 (vars(self.core), 'OPENAI_LAB_MODEL', 'other')]:
            with patch.dict(target, {key: new}), self.assertRaises(HTTPException) as ex:
                ai.interpret(self.core, self.report, token, scope=self.scope)
            self.assertEqual(ex.exception.status_code, 409)
        self.network.assert_not_called()

    def test_no_samples_when_intervals_do_not_match(self):
        self.report['windowConflict'] = True
        values = json.loads(self.preview()['content'])
        self.assertFalse(set(values).intersection({'factors', 'timelineSeconds', 'alignment', 'metrics'}))
        self.assertIn('coachForNextNight', values)

    def test_unavailable_or_empty_no_send(self):
        for report, code in [(dict(summary={}, details={}), 422), (self.report, 503)]:
            if code == 503:
                self.core.OPENAI_API_KEY = ''
            with self.assertRaises(HTTPException) as ex:
                ai.interpret(self.core, report, None, scope=self.scope)
            self.assertEqual(ex.exception.status_code, code)
        self.network.assert_not_called()

    def test_no_shared_concurrent_request_or_automatic_retries(self):
        token = self.preview()['approval']
        with ai._busy, self.assertRaises(HTTPException) as busy:
            ai.interpret(self.core, self.report, token, scope=self.scope)
        self.assertEqual(busy.exception.status_code, 409)
        self.network.assert_not_called()
        for error, expected in [(HTTPError('test', 429, 'private', {}, None), 429),
                                (HTTPError('test', 401, 'private', {}, None), 503), (TimeoutError(), 504)]:
            self.open.reset_mock()
            self.open.side_effect = error
            with self.assertRaises(HTTPException) as ex:
                ai.interpret(self.core, self.report, token, scope=self.scope)
            self.open.assert_called_once()
            self.assertEqual(ex.exception.status_code, expected)
            self.assertNotIn('private', ex.exception.detail)

    def test_partial_refused_and_malformed_outputs_are_not_displayed(self):
        token = self.preview()['approval']
        for response in [{**self.payload, 'status': 'incomplete'}, {},
                         {'status': 'completed', 'output': [{'type': 'message', 'content': [
                             {'type': 'refusal', 'text': 'private'}]}]},
                         {'status': 'completed', 'output': [{'type': 'message', 'content': [
                             {'type': 'output_text', 'text': '{"overview":"private"}'}]}]}]:
            self.open.return_value = io.BytesIO(json.dumps(response).encode())
            with self.assertRaises(HTTPException) as ex:
                ai.interpret(self.core, self.report, token, scope=self.scope)
            self.assertEqual(ex.exception.status_code, 502)
            self.assertNotIn('private', ex.exception.detail)

    def confirm(self):
        token = self.preview()['approval']
        self.open.return_value = io.BytesIO(json.dumps(self.payload).encode())
        return ai.interpret(self.core, self.report, token, scope=self.scope)

    def test_saved_night_survives_reload_without_prompt_identifiers_or_an_api_key(self):
        self.preview()
        self.assertEqual(list(self.directory.iterdir()), [])
        result = self.confirm()
        self.assertTrue(result['saved'])
        self.assertFalse(result['changed'])
        self.assertIn('timelineSeconds', result['fields'])
        path, = self.directory.rglob('*.json')
        raw = path.read_text('utf8')
        for excluded in ('private', 'approval', 'heartRate', 'awakeCount', 'history', 'startAt', 'content', *self.scope):
            self.assertNotIn(excluded, raw)
        self.open.reset_mock()
        self.core.OPENAI_API_KEY = ''
        self.core.OPENAI_LAB_MODEL = 'another-model'
        night = dict(self.report, note='different', fetchedAt='changed')
        ai.attach_saved(self.core, self.scope, night)
        saved = night['savedInterpretation']
        self.assertEqual(saved['savedAt'], result['savedAt'])
        self.assertEqual(saved['analysis'], self.output)
        self.assertEqual(saved['model'], 'test')
        self.assertFalse(saved['changed'])
        self.assertNotIn('owner', saved)
        self.assertNotIn('fingerprint', saved)
        new = dict(self.report, summary={**self.report['summary'], 'score': 92})
        ai.attach_saved(self.core, self.scope, new)
        self.assertTrue(new['savedInterpretation']['changed'])
        self.assertEqual(new['savedInterpretation']['analysis'], self.output)
        self.open.assert_not_called()

    def test_newest_success_replaces_one_file_only_and_failure_keeps_previous(self):
        first = self.confirm()
        path, = self.directory.rglob('*.json')
        raw = path.read_bytes()
        original = self.output.copy()
        changed = dict(self.output, overview='Novo tumačenje.')
        self.payload['output'][0]['content'][0]['text'] = json.dumps(changed)
        with patch.object(ai.daily_source_archive, '_replace', side_effect=OSError('private')):
            reply = self.confirm()
            self.assertFalse(reply['saved'])
            self.assertEqual(reply['analysis'], changed)
        self.assertEqual(path.read_bytes(), raw)
        with patch.object(ai, '_ask', side_effect=HTTPException(502, 'test')), self.assertRaises(HTTPException):
            self.confirm()
        self.assertEqual(path.read_bytes(), raw)
        self.assertEqual(first['analysis'], original)
        self.assertTrue(self.confirm()['saved'])
        self.assertEqual(list(self.directory.rglob('*.json')), [path])
        night = dict(self.report)
        ai.attach_saved(self.core, self.scope, night)
        self.assertEqual(night['savedInterpretation']['analysis'], changed)

    def test_account_archive_and_day_are_isolated_and_a_switch_aborts_the_write(self):
        token = self.preview()['approval']
        other = self.scope[0], 'c'*64
        with self.assertRaises(HTTPException) as ex:
            ai.interpret(self.core, self.report, token, scope=other)
        self.assertEqual(ex.exception.status_code, 409)
        self.open.assert_not_called()
        self.verified.side_effect = [self.scope, other]
        with self.assertRaises(HTTPException):
            self.confirm()
        self.assertEqual(list(self.directory.iterdir()), [])
        self.verified.side_effect = None
        self.confirm()
        for profile in (other, ('d'*64, self.scope[1])):
            night = dict(self.report)
            ai.attach_saved(self.core, profile, night)
            self.assertNotIn('savedInterpretation', night)
        night = dict(self.report, date='2025-11-16')
        ai.attach_saved(self.core, self.scope, night)
        self.assertNotIn('savedInterpretation', night)
        file, = self.directory.rglob('*.json')
        for bad in (b'{}', b'X'*33000, file.read_bytes().replace(b'2025-11-15',b'2025-11-16')):
            file.write_bytes(bad)
            result = dict(self.report)
            ai.attach_saved(self.core, self.scope, result)
            self.assertTrue(result['interpretationUnavailable'])
            self.assertNotIn('savedInterpretation', result)

    def test_private_http_reopen_uses_saved_night_only_for_daily_view(self):
        import app
        from fastapi.testclient import TestClient
        from studio_analytics import sleep_view
        client = TestClient(app.app, base_url='https://testserver')
        self.addCleanup(client.close)
        self.core.iso_today = lambda: date(2025, 11, 16)
        query = '/api/analytics/sleep?date='+self.report['date']
        with (patch.object(app, 'core', self.core),
              patch.object(ai.mcp_rich_passive, 'enabled', return_value=True),
              patch.object(sleep_view, 'report', side_effect=lambda *args: dict(self.report))):
            self.assertNotIn('savedInterpretation', client.get(query).json())
            self.confirm()
            self.open.reset_mock()
            reply = client.get(query)
            self.assertEqual(reply.status_code, 200)
            self.assertIn('no-store', reply.headers['cache-control'])
            self.assertEqual(reply.json()['savedInterpretation']['analysis'], self.output)
            self.assertNotIn('savedInterpretation', client.get(query+'&period=7').json())
            self.verified.return_value = None
            self.assertEqual(client.get(query).status_code, 503)
            self.open.assert_not_called()

    def test_private_http_preview_stops_before_the_provider(self):
        import app
        from fastapi.testclient import TestClient
        client = TestClient(app.app, base_url='https://testserver')
        self.addCleanup(client.close)
        path = '/api/analytics/sleep/interpret'
        headers = {'Origin': 'https://testserver', 'Sec-Fetch-Site': 'same-origin', 'X-Studio-Sleep': 'preview'}
        body = {'day': self.report['date']}
        with patch.object(app, 'core', self.core), patch.object(app, '_sleep_for_profile', return_value=(self.report, self.scope)) as read:
            preview = client.post(path, headers=headers, json=body)
            self.assertEqual(preview.status_code, 200)
            self.assertIn('no-store', preview.headers['cache-control'])
            self.assertTrue(preview.json()['approval'])
            self.assertNotIn('analysis', preview.json())
            self.assertNotIn('private', preview.json()['content'])
            for bad in [{'X-Studio-Sleep': 'confirm'}, {'Origin': 'https://unrelated'}]:
                self.assertEqual(client.post(path, headers={**headers, **bad}, json=body).status_code, 403)
            read.assert_called_once()
            self.network.assert_not_called()

    def test_route_checks_origin_and_confirmation_and_reloads_one_night(self):
        import app
        day = date.fromisoformat(self.report['date'])
        def invoke(action, approval=None, origin='https://testserver'):
            req = Request({'type': 'http', 'method': 'POST', 'scheme': 'https', 'path': '/api/analytics/sleep/interpret',
                           'headers': [(b'host', b'testserver'), (b'origin', origin.encode()),
                                       (b'content-type', b'application/json'), (b'x-studio-sleep', action.encode())]})
            response = Response()
            result = app.interpret_sleep(app.SleepInterpretationRequest(day=day, approval=approval), req, response)
            self.assertIn('no-store', response.headers['cache-control'])
            return result
        with patch.object(app, 'core', self.core), patch.object(app, '_sleep_for_profile', return_value=(self.report, self.scope)) as read:
            with self.assertRaises(ValidationError):
                app.SleepInterpretationRequest(day=day, arbitraryText='private')
            for args in [('preview', None, 'https://unrelated'), ('confirm', None), ('preview','0'*64)]:
                with self.assertRaises(HTTPException) as ex:
                    invoke(*args)
                self.assertEqual(ex.exception.status_code, 403)
            read.assert_not_called()
            token = invoke('preview')['approval']
            self.open.assert_not_called()
            self.open.return_value = io.BytesIO(json.dumps(self.payload).encode())
            self.assertEqual(invoke('confirm', token)['analysis'], self.output)
            self.assertEqual(read.call_count, 2)
            self.assertFalse(read.call_args.kwargs["include_saved"])
            self.assertEqual(read.call_args.args[1:], (day, 1))
            self.open.assert_called_once()
