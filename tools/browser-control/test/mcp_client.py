# Copyright (c) 2026 LFC Foundry. MIT License.
"""Small test-only MCP stdio client; uses only Python's standard library."""
import json
import os
import select
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SERVER = HERE.parent / 'server.mjs'


class McpProcess:
    def __init__(self, env=None):
        child_env = os.environ.copy()
        if env:
            child_env.update(env)
        self.process = subprocess.Popen(
            [os.environ.get('NODE', 'node'), str(SERVER)],
            cwd=ROOT,
            env=child_env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding='utf-8',
            bufsize=1,
        )
        self.sequence = 0

    def _read_message(self, timeout=15):
        ready, _, _ = select.select([self.process.stdout], [], [], timeout)
        if not ready:
            raise TimeoutError('MCP server did not answer within %.1f seconds' % timeout)
        line = self.process.stdout.readline()
        if not line:
            stderr = self.process.stderr.read()[-3000:]
            raise RuntimeError('MCP server closed stdout (exit %s): %s' % (self.process.poll(), stderr.strip()))
        return json.loads(line)

    def request(self, method, params=None, timeout=15):
        self.sequence += 1
        request_id = self.sequence
        message = {'jsonrpc': '2.0', 'id': request_id, 'method': method, 'params': params or {}}
        self.process.stdin.write(json.dumps(message, separators=(',', ':')) + '\n')
        self.process.stdin.flush()
        end = time.monotonic() + timeout
        while True:
            reply = self._read_message(max(0.1, end - time.monotonic()))
            if reply.get('id') == request_id:
                if 'error' in reply:
                    raise RuntimeError('%s: %s' % (method, reply['error'].get('message', reply['error'])))
                return reply.get('result', {})

    def start(self):
        result = self.request('initialize', {
            'protocolVersion': '2025-06-18',
            'capabilities': {},
            'clientInfo': {'name': 'lfcfoundry-browser-control-test', 'version': '1.0.0'},
        })
        self.notify('notifications/initialized')
        return result

    def notify(self, method, params=None):
        self.process.stdin.write(json.dumps({
            'jsonrpc': '2.0', 'method': method, 'params': params or {}
        }, separators=(',', ':')) + '\n')
        self.process.stdin.flush()

    def call(self, name, arguments=None, timeout=45):
        result = self.request('tools/call', {
            'name': name,
            'arguments': arguments or {},
        }, timeout=timeout)
        if result.get('isError'):
            message = '\n'.join(part.get('text', '') for part in result.get('content', []))
            raise RuntimeError('%s: %s' % (name, message))
        return result

    @staticmethod
    def text(result):
        return next(part['text'] for part in result['content'] if part['type'] == 'text')

    def close(self):
        if self.process.poll() is None:
            try:
                self.process.stdin.close()
                self.process.wait(timeout=3)
            except (BrokenPipeError, subprocess.TimeoutExpired):
                self.process.terminate()
                try:
                    self.process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=2)
        if self.process.stderr:
            self.process.stderr.close()
        if self.process.stdout:
            self.process.stdout.close()
