# Copyright (c) 2026 LFC Foundry. MIT License.
import json
import os
import tempfile
from pathlib import Path
from mcp_client import McpProcess

with tempfile.TemporaryDirectory(prefix='browser-control-test-runner-') as warm:
    Path(warm, 'chromium.lock').write_text(str(os.getpid()))
    client = McpProcess({'TEST_RUNNER_WARM': warm})
    try:
        initialized = client.start()
        assert initialized['protocolVersion'] == '2025-06-18'
        listed = client.request('tools/list')
        names = {tool['name'] for tool in listed['tools']}
        expected = {
            'browser_list', 'browser_start', 'browser_status', 'browser_navigate',
            'browser_snapshot', 'browser_screenshot', 'browser_click', 'browser_type',
            'browser_press', 'browser_select', 'browser_wait', 'browser_set_viewport',
            'browser_evaluate', 'browser_console', 'browser_close',
        }
        assert expected <= names, 'missing tools: %s' % sorted(expected - names)
        inventory = json.loads(client.text(client.call('browser_list')))
        assert [item['browser'] for item in inventory] == ['chromium', 'firefox', 'webkit']
        status = json.loads(client.text(client.call('browser_status')))
        assert status == {'active': False}
        result = client.request('tools/call', {'name': 'browser_snapshot', 'arguments': {}})
        assert result.get('isError') is True
        assert 'no browser session' in client.text(result)
        if inventory[0]['executable']:
            busy = client.request('tools/call', {
                'name': 'browser_start', 'arguments': {'browser': 'chromium'},
            })
            assert busy.get('isError') is True
            assert 'busy' in client.text(busy)
        print('PASS MCP stdio initialization, tool catalog, inventory, idle state, errors and lock handling')
    finally:
        client.close()
