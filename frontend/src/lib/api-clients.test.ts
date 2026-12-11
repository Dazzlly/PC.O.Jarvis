import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SETTINGS_KEY = 'openjarvis-settings';
const fetchMock = vi.fn<typeof fetch>();

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(k: string): string | null {
    return this.store.has(k) ? (this.store.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.store.set(k, String(v));
  }
  removeItem(k: string): void {
    this.store.delete(k);
  }
  clear(): void {
    this.store.clear();
  }
}

async function freshApi() {
  return await import('./api');
}

async function freshConnectorsApi() {
  return await import('./connectors-api');
}

function okJson(body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function authHeaderSent(): string | undefined {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit?];
  const headers = init?.headers as Record<string, string> | undefined;
  return headers?.Authorization;
}

describe('api auth and request helpers', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon-key');
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage =
      new MemoryStorage();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    (globalThis as unknown as { localStorage?: MemoryStorage }).localStorage =
      undefined;
  });

  describe('Desktop transcription', () => {
    it('passes the language, hint and configured key to the native command', async () => {
      const invoke = vi.fn().mockResolvedValue({ text: 'Jarvis' });
      vi.doMock('@tauri-apps/api/core', () => ({ invoke }));
      vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'test-key' }),
      );
      try {
        const { transcribeAudio } = await freshApi();
        await transcribeAudio(new Blob([new Uint8Array([1, 2])]), 'clip.wav', {
          hotwords: 'Jarvis',
          language: 'en',
        });
        expect(invoke).toHaveBeenCalledWith('transcribe_audio', {
          apiUrl: 'https://jarvis.example',
          apiKey: 'test-key',
          audioData: [1, 2],
          filename: 'clip.wav',
          hotwords: 'Jarvis',
          language: 'en',
        });
      } finally {
        vi.doUnmock('@tauri-apps/api/core');
        vi.unstubAllGlobals();
      }
    });
  });

  describe('Desktop model list', () => {
    it('falls back to the authenticated API when the native result is not a model list', async () => {
      const invoke = vi.fn().mockResolvedValue({ detail: 'Invalid API key' });
      vi.doMock('@tauri-apps/api/core', () => ({ invoke }));
      vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'test-key' }),
      );
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ data: [{ id: 'qwen3:8b' }] }), { status: 200 }),
      );
      try {
        const { fetchModels } = await freshApi();
        await expect(fetchModels()).resolves.toEqual([{ id: 'qwen3:8b' }]);
        expect(invoke).toHaveBeenCalledWith('fetch_models', { apiUrl: 'https://jarvis.example' });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://jarvis.example/v1/models');
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
      } finally {
        vi.doUnmock('@tauri-apps/api/core');
        vi.unstubAllGlobals();
      }
    });

    it('uses the native model list when it has the expected shape', async () => {
      const invoke = vi.fn().mockResolvedValue({ data: [{ id: 'qwen3:8b' }] });
      vi.doMock('@tauri-apps/api/core', () => ({ invoke }));
      vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
      try {
        const { fetchModels } = await freshApi();
        await expect(fetchModels()).resolves.toEqual([{ id: 'qwen3:8b' }]);
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        vi.doUnmock('@tauri-apps/api/core');
        vi.unstubAllGlobals();
      }
    });
  });

  describe('getApiKey', () => {
    it('returns empty string when no key is configured', async () => {
      const { getApiKey } = await freshApi();
      expect(getApiKey()).toBe('');
    });

    it('reads apiKey from the openjarvis-settings localStorage blob', async () => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'http://x', apiKey: 'sk-local-123' }),
      );
      const { getApiKey } = await freshApi();
      expect(getApiKey()).toBe('sk-local-123');
    });

    it('returns empty string when the blob has no apiKey field', async () => {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiUrl: 'http://x' }));
      const { getApiKey } = await freshApi();
      expect(getApiKey()).toBe('');
    });
  });

  describe('authHeaders', () => {
    it('omits Authorization when no key is set (keyless default unchanged)', async () => {
      const { authHeaders } = await freshApi();
      expect(authHeaders()).toEqual({});
    });

    it('adds a Bearer Authorization header when a key is set', async () => {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiKey: 'sk-local-123' }));
      const { authHeaders } = await freshApi();
      expect(authHeaders()).toEqual({ Authorization: 'Bearer sk-local-123' });
    });

    it('merges extra headers alongside Authorization', async () => {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiKey: 'sk-local-123' }));
      const { authHeaders } = await freshApi();
      expect(authHeaders({ 'Content-Type': 'application/json' })).toEqual({
        'Content-Type': 'application/json',
        Authorization: 'Bearer sk-local-123',
      });
    });
  });

  describe('apiFetch', () => {
    it('sends request with Bearer authorization and prefixes base url for relative paths', async () => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'sk-local-123' }),
      );
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { apiFetch } = await freshApi();

      await apiFetch('/api/digest');

      expect(fetchMock).toHaveBeenCalledWith('https://jarvis.example/api/digest', {
        headers: { Authorization: 'Bearer sk-local-123' },
      });
    });

    it('preserves same-server absolute URLs and does not duplicate base url', async () => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'sk-local-123' }),
      );
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { apiFetch } = await freshApi();

      await apiFetch('https://jarvis.example/api/digest/audio');

      expect(fetchMock).toHaveBeenCalledWith('https://jarvis.example/api/digest/audio', {
        headers: { Authorization: 'Bearer sk-local-123' },
      });
    });

    it.each([
      'https://attacker.example/api/digest/audio',
      'http://jarvis.example/api/digest/audio',
      'https://jarvis.example:8443/api/digest/audio',
      '//attacker.example/api/digest/audio',
      'https://jarvis.example@attacker.example/audio',
      'https://attacker@jarvis.example/audio',
      'data:audio/mp3;base64,AAAA',
      'blob:https://jarvis.example/123',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https:\\attacker.example/audio',
      '/\\attacker.example/audio',
      'https://jarvis.example\n.attacker.example/audio',
    ])('rejects an unsafe destination without sending credentials: %s', async (url) => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          apiUrl: 'https://jarvis.example',
          apiKey: 'private-server-key',
        }),
      );
      const { apiFetch } = await freshApi();
      await expect(apiFetch(url)).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps requests inside a configured reverse-proxy prefix', async () => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          apiUrl: 'https://jarvis.example/oj',
          apiKey: 'private-server-key',
        }),
      );
      fetchMock.mockResolvedValue(new Response('{}'));
      const { apiFetch } = await freshApi();
      await apiFetch('/api/digest/audio');
      expect(fetchMock.mock.calls[0][0]).toBe('https://jarvis.example/oj/api/digest/audio');
      await expect(apiFetch('https://jarvis.example/another-app/audio')).rejects.toThrow();
      await expect(apiFetch('/../another-app/audio')).rejects.toThrow();
      await expect(apiFetch('/%2e%2e%2fanother-app/audio')).rejects.toThrow();
      await expect(apiFetch('/%2e%2e%5canother-app/audio')).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('preserves relative requests on the current page origin', async () => {
      vi.stubEnv('VITE_API_URL', '');
      vi.stubGlobal('window', { location: { href: 'https://web.example/chat' } });
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiKey: 'page-api-key' }));
      fetchMock.mockResolvedValue(new Response('{}'));
      try {
        const { apiFetch } = await freshApi();
        await apiFetch('/api/digest/audio');
        expect(fetchMock).toHaveBeenCalledWith('/api/digest/audio', {
          headers: { Authorization: 'Bearer page-api-key' },
        });
        await expect(apiFetch('https://other.example/audio')).rejects.toThrow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('merges caller-specified headers with authHeaders', async () => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'sk-local-123' }),
      );
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { apiFetch } = await freshApi();

      await apiFetch('/api/digest', { headers: { 'Custom-Header': '1' } });

      expect(fetchMock).toHaveBeenCalledWith('https://jarvis.example/api/digest', {
        headers: {
          'Custom-Header': '1',
          Authorization: 'Bearer sk-local-123',
        },
      });
    });
  });

  describe('managed agent channels', () => {
    beforeEach(() => {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ apiUrl: 'https://jarvis.example', apiKey: 'test-key' }),
      );
    });

    it('authenticates channel binding against the configured server', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { bindAgentChannel } = await freshApi();

      await bindAgentChannel('agent-1', 'sendblue', { phone: '+15555550123' });

      expect(fetchMock).toHaveBeenCalledWith(
        'https://jarvis.example/v1/managed-agents/agent-1/channels',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer test-key',
          },
          body: JSON.stringify({
            channel_type: 'sendblue',
            config: { phone: '+15555550123' },
            routing_mode: 'dedicated',
          }),
        },
      );
    });

    it('authenticates channel removal', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
      const { unbindAgentChannel } = await freshApi();

      await unbindAgentChannel('agent-1', 'binding-1');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://jarvis.example/v1/managed-agents/agent-1/channels/binding-1',
        { method: 'DELETE', headers: { Authorization: 'Bearer test-key' } },
      );
    });
  });

  describe('tool credentials', () => {
    it('reads credential status from the local server', async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ TAVILY_API_KEY: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      const { fetchToolCredentialStatus } = await freshApi();

      await expect(fetchToolCredentialStatus('web_search')).resolves.toEqual({
        TAVILY_API_KEY: true,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        '/v1/tools/web_search/credentials/status',
        { headers: {} },
      );
    });

    it('saves a tool credential through the local server', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { saveToolCredentials } = await freshApi();

      await saveToolCredentials('web_search', {
        TAVILY_API_KEY: 'tvly-test',
      });

      expect(fetchMock).toHaveBeenCalledWith('/v1/tools/web_search/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ TAVILY_API_KEY: 'tvly-test' }),
      });
    });

    it('deletes a tool credential through the local server', async () => {
      fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
      const { deleteToolCredential } = await freshApi();

      await deleteToolCredential('web_search', 'TAVILY_API_KEY');

      expect(fetchMock).toHaveBeenCalledWith(
        '/v1/tools/web_search/credentials/TAVILY_API_KEY',
        { method: 'DELETE', headers: {} },
      );
    });
  });
});

describe('getMemoryStats', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_API_URL', '');
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage =
      new MemoryStorage();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    (globalThis as unknown as { localStorage?: MemoryStorage }).localStorage =
      undefined;
  });

  it('shows the server detail and HTTP status for a backend failure', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ detail: 'openjarvis_rust is missing from the serving environment' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const { getMemoryStats } = await freshApi();

    await expect(getMemoryStats()).rejects.toThrow(
      'openjarvis_rust is missing from the serving environment (HTTP 503)',
    );
  });

  it('keeps the HTTP status when a failed response has no JSON detail', async () => {
    fetchMock.mockResolvedValue(new Response('Internal Server Error', { status: 500 }));
    const { getMemoryStats } = await freshApi();

    await expect(getMemoryStats()).rejects.toThrow('Memory status request failed (HTTP 500)');
  });

  it('retries successfully against the updated API URL after a connection failure', async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiUrl: 'http://localhost:8000' }));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ backend: 'sqlite', entries: 3 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const { getMemoryStats } = await freshApi();

    await expect(getMemoryStats()).rejects.toThrow(/Check the server status and API URL/);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiUrl: 'http://localhost:8010' }));
    await expect(getMemoryStats()).resolves.toEqual({ backend: 'sqlite', entries: 3 });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://localhost:8000/v1/memory/stats',
      'http://localhost:8010/v1/memory/stats',
    ]);
  });
});

describe('connectors-api sends the Bearer auth header', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon-key');
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
    (globalThis as unknown as { localStorage: MemoryStorage }).localStorage =
      new MemoryStorage();
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ apiKey: 'sk-local-123' }),
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    (globalThis as unknown as { localStorage?: MemoryStorage }).localStorage =
      undefined;
  });

  it('listConnectors', async () => {
    fetchMock.mockResolvedValue(okJson({ connectors: [] }));
    const { listConnectors } = await freshConnectorsApi();
    await listConnectors();
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('getConnector', async () => {
    fetchMock.mockResolvedValue(okJson({}));
    const { getConnector } = await freshConnectorsApi();
    await getConnector('gmail');
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('connectSource', async () => {
    fetchMock.mockResolvedValue(okJson({}));
    const { connectSource } = await freshConnectorsApi();
    await connectSource('gmail', {});
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('disconnectSource', async () => {
    fetchMock.mockResolvedValue(okJson({}));
    const { disconnectSource } = await freshConnectorsApi();
    await disconnectSource('gmail');
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('disconnectSource surfaces a 409 with its actionable backend detail', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: "Sync for 'gmail' is still stopping; indexed content was not purged",
        }),
        {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );
    const { ConnectorApiError, disconnectSource } = await freshConnectorsApi();

    await expect(disconnectSource('gmail')).rejects.toEqual(
      expect.objectContaining({
        name: ConnectorApiError.name,
        status: 409,
        message: expect.stringContaining('still stopping'),
      }),
    );
  });

  it('keeps a pending disconnect active and retries until cleanup succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: 'Sync is still stopping' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(okJson({ status: 'disconnected' }));
    const onPending = vi.fn();
    const { disconnectSourceUntilComplete } = await freshConnectorsApi();

    await disconnectSourceUntilComplete('gmail', {
      retryDelayMs: 0,
      onPending,
    });

    expect(onPending).toHaveBeenCalledOnce();
    expect(onPending).toHaveBeenCalledWith('Sync is still stopping');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('getSyncStatus', async () => {
    fetchMock.mockResolvedValue(okJson({}));
    const { getSyncStatus } = await freshConnectorsApi();
    await getSyncStatus('gmail');
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('triggerSync', async () => {
    fetchMock.mockResolvedValue(okJson({}));
    const { triggerSync } = await freshConnectorsApi();
    await triggerSync('gmail');
    expect(authHeaderSent()).toBe('Bearer sk-local-123');
  });

  it('OAuth polling waits for a real connected state before resolving', async () => {
    vi.useFakeTimers();
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    try {
      fetchMock
        .mockResolvedValueOnce(okJson({ connected: false }))
        .mockResolvedValueOnce(okJson({ connected: true }));
      const { startServerOAuth } = await freshConnectorsApi();

      let resolved = false;
      const flow = startServerOAuth('spotify').then(() => {
        resolved = true;
      });
      await vi.advanceTimersByTimeAsync(2000);
      expect(resolved).toBe(false);
      await vi.advanceTimersByTimeAsync(2000);
      await flow;

      expect(resolved).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(open).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
