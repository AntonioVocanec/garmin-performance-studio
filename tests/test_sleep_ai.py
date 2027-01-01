import io
import json
from datetime import date, timezone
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
        return ai.interpret(self.core, self.report, None)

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

    def test_only_confirmed_content_sent_once_without_storage(self):
        preview = self.preview()
        self.open.return_value = io.BytesIO(json.dumps(self.payload).encode())
        answer = ai.interpret(self.core, self.report, preview['approval'])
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
                ai.interpret(self.core, self.report, token)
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
                ai.interpret(self.core, report, None)
            self.assertEqual(ex.exception.status_code, code)
        self.network.assert_not_called()

    def test_no_shared_concurrent_request_or_automatic_retries(self):
        token = self.preview()['approval']
        with ai._busy, self.assertRaises(HTTPException) as busy:
            ai.interpret(self.core, self.report, token)
        self.assertEqual(busy.exception.status_code, 409)
        self.network.assert_not_called()
        for error, expected in [(HTTPError('test', 429, 'private', {}, None), 429),
                                (HTTPError('test', 401, 'private', {}, None), 503), (TimeoutError(), 504)]:
            self.open.reset_mock()
            self.open.side_effect = error
            with self.assertRaises(HTTPException) as ex:
                ai.interpret(self.core, self.report, token)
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
                ai.interpret(self.core, self.report, token)
            self.assertEqual(ex.exception.status_code, 502)
            self.assertNotIn('private', ex.exception.detail)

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
        with patch.object(app, 'core', self.core), patch.object(app, 'dated_sleep_report', return_value=self.report) as read:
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
            self.assertEqual(read.call_args.args[1:], (day, 1))
            self.open.assert_called_once()
