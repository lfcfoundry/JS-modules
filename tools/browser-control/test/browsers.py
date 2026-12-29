# Copyright (c) 2026 LFC Foundry. MIT License.
import base64
import json
from mcp_client import McpProcess

HTML = '''<!doctype html><title>Browser control smoke</title><main>
<h1>Ready</h1><label>Query <input id="query" placeholder="type here"></label>
<label>Choice <select id="choice"><option value="a">A</option><option value="b">B</option></select></label>
<button id="go" type="button">Apply</button><output id="result">Waiting</output></main>'''


client = McpProcess()

try:
    client.start()
    for browser, version_pattern in [
        ('chromium', '156.0.8078.79'),
        ('firefox', '158'),
        ('webkit', '2.54.5'),
    ]:
        started = json.loads(client.text(client.call('browser_start', {
            'browser': browser, 'width': 1024, 'height': 768,
        }, timeout=120)))
        version = started['version']
        assert version_pattern in version, '%s unexpected version: %s' % (browser, version)
        actual = started['viewport']['actual']
        assert actual['width'] > 0 and actual['height'] > 0
        bad_url = client.request('tools/call', {'name': 'browser_navigate', 'arguments': {'url': 'file:///etc/passwd'}})
        assert bad_url.get('isError') is True and 'only http' in client.text(bad_url)
        client.call('browser_navigate', {'url': 'about:blank'}, timeout=30)
        client.call('browser_wait', {'selector': 'body'}, timeout=30)
        client.call('browser_evaluate', {
            'script': 'document.documentElement.innerHTML = ' + json.dumps(HTML) + '; return true',
        }, timeout=30)
        client.call('browser_evaluate', {
            'script': "document.querySelector('#go').addEventListener('click', () => { document.querySelector('#result').textContent = document.querySelector('#query').value + ':' + document.querySelector('#choice').value; console.log('control-fixture-ready') }); return true",
        }, timeout=30)
        client.call('browser_type', {'selector': '#query', 'text': 'discard'}, timeout=30)
        client.call('browser_type', {'selector': '#query', 'text': 'MCP', 'replace': True}, timeout=30)
        client.call('browser_press', {'key': 'Control+a'}, timeout=30)
        selected = json.loads(client.text(client.call('browser_evaluate', {
            'script': "return { start: document.querySelector('#query').selectionStart, end: document.querySelector('#query').selectionEnd }",
        }, timeout=30)))
        assert selected == {'start': 0, 'end': 3}, '%s modifier key result %r' % (browser, selected)
        client.call('browser_select', {'selector': '#choice', 'value': 'b'}, timeout=30)
        client.call('browser_click', {'selector': '#go'}, timeout=30)
        client.call('browser_press', {'key': 'Escape'}, timeout=30)
        viewport = json.loads(client.text(client.call('browser_set_viewport', {
            'width': 960, 'height': 720,
        }, timeout=30)))
        assert viewport['requested'] == {'width': 960, 'height': 720}
        assert viewport['actual']['width'] > 0 and viewport['actual']['height'] > 0
        if browser != 'webkit':
            assert viewport['actual'] == {'width': 960, 'height': 720}
        console = json.loads(client.text(client.call('browser_console', {'clear': True}, timeout=30)))
        assert isinstance(console, list)
        if browser != 'webkit':
            assert any('control-fixture-ready' in item['message'] for item in console)
        snapshot = json.loads(client.text(client.call('browser_snapshot', {'maxChars': 2500})))
        assert snapshot['title'] == 'Browser control smoke'
        assert 'MCP:b' in snapshot['text']
        evaluated = json.loads(client.text(client.call('browser_evaluate', {
            'script': "return { result: document.querySelector('#result').textContent, width: innerWidth }",
        }, timeout=30)))
        assert evaluated == {'result': 'MCP:b', 'width': viewport['actual']['width']}, '%s evaluation returned %r' % (browser, evaluated)
        shot = client.call('browser_screenshot', timeout=45)
        image = next(part for part in shot['content'] if part['type'] == 'image')
        assert image['mimeType'] == 'image/png'
        assert len(base64.b64decode(image['data'])) > 500
        status = json.loads(client.text(client.call('browser_status')))
        assert status['browser'] == browser and status['version'] == version
        client.call('browser_close')
        print('PASS %s %s: navigate, wait, type/replace, select, click, keys, viewport, snapshot, evaluate, console, screenshot' % (browser, version))
finally:
    try:
        client.call('browser_close')
    except Exception:
        pass
    client.close()
