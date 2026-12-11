import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAgentSchedule, normalizeAgentSchedule } from './agent-schedule';
import {
  audioFromCompletionChunk,
  engineFromCompletionChunk,
  resolveChatEngine,
} from './chat-telemetry';
import { toSpeakableText } from './message-text';
import { isEmbedOnlyModel } from './model-capabilities';
import { ensureRandomUUID } from './polyfills';
import {
  TIMEZONE_HEADER,
  deviceTimeZone,
  isValidTimeZone,
  resolveTimeZone,
  timeZoneHeaders,
  utcOffsetLabel,
} from './timezone';
import { serializeToolCallArguments } from './tool-call';

describe('getAgentSchedule', () => {
  it('reads schedule fields from the nested agent config', () => {
    expect(
      getAgentSchedule({
        config: {
          schedule_type: 'cron',
          schedule_value: '0 9 * * *',
        },
      }),
    ).toEqual({ type: 'cron', value: '0 9 * * *' });
  });

  it('normalizes numeric interval values for display', () => {
    expect(
      getAgentSchedule({
        config: { schedule_type: 'interval', schedule_value: 300 },
      }),
    ).toEqual({ type: 'interval', value: '300' });
  });

  it('prefers nested config over legacy top-level fields', () => {
    expect(
      getAgentSchedule({
        config: {
          schedule_type: 'cron',
          schedule_value: '0 9 * * *',
        },
        schedule_type: 'manual',
        schedule_value: '',
      }),
    ).toEqual({ type: 'cron', value: '0 9 * * *' });
  });

  it('falls back to legacy top-level fields for older servers', () => {
    expect(
      getAgentSchedule({
        config: {},
        schedule_type: 'interval',
        schedule_value: '60',
      }),
    ).toEqual({ type: 'interval', value: '60' });
  });
});

describe('normalizeAgentSchedule', () => {
  it('fills the displayed one-hour default for an untouched hourly preset', () => {
    expect(normalizeAgentSchedule('hourly', '')).toEqual({
      type: 'interval',
      value: '3600',
    });
  });

  it('does not reuse a cron value as an interval', () => {
    expect(normalizeAgentSchedule('hourly', '0 9 * * *')).toEqual({
      type: 'interval',
      value: '3600',
    });
  });

  it('replaces a non-positive interval with the one-hour default', () => {
    expect(normalizeAgentSchedule('hourly', 0)).toEqual({
      type: 'interval',
      value: '3600',
    });
  });

  it('does not reuse an interval value as a daily cron expression', () => {
    expect(normalizeAgentSchedule('daily', '3600')).toEqual({
      type: 'cron',
      value: '0 9 * * *',
    });
  });

  it('preserves a user-selected hourly interval', () => {
    expect(normalizeAgentSchedule('hourly', '7200')).toEqual({
      type: 'interval',
      value: '7200',
    });
  });

  it('uses a safe weekly default when no day has been selected', () => {
    expect(normalizeAgentSchedule('weekly', '')).toEqual({
      type: 'cron',
      value: '0 9 * * 1',
    });
  });

  it('clears the value for a manual schedule', () => {
    expect(normalizeAgentSchedule('manual', '3600')).toEqual({
      type: 'manual',
      value: '',
    });
  });
});

describe('chat engine telemetry', () => {
  it('reads the routed engine from the completion finish chunk', () => {
    expect(
      engineFromCompletionChunk({
        choices: [{ finish_reason: 'stop' }],
        telemetry: { engine: 'cloud' },
      }),
    ).toBe('cloud');
  });

  it('uses the routed cloud engine instead of a multi-engine server label', () => {
    expect(
      resolveChatEngine({
        routedEngine: 'cloud',
        serverEngine: 'multi',
        selectedModel: 'vendor-short-alias',
      }),
    ).toBe('cloud');
  });

  it('uses the routed LiteLLM engine for provider aliases', () => {
    expect(
      resolveChatEngine({
        routedEngine: 'litellm',
        serverEngine: 'multi',
        selectedModel: 'fast',
      }),
    ).toBe('litellm');
  });

  it('carries the per-request finish label through the streamed chat flow', () => {
    const chunks = [
      { choices: [{ delta: { role: 'assistant' } }] },
      { choices: [{ delta: { content: 'local answer' } }] },
      {
        choices: [{ delta: {}, finish_reason: 'stop' }],
        telemetry: { engine: 'ollama' },
      },
    ];
    let routedEngine: string | undefined;
    for (const chunk of chunks) {
      routedEngine = engineFromCompletionChunk(chunk) ?? routedEngine;
    }

    expect(
      resolveChatEngine({
        routedEngine,
        serverEngine: 'multi',
        selectedModel: 'qwen3:8b',
      }),
    ).toBe('ollama');
  });

  it('falls back to server info, then the legacy model heuristic', () => {
    expect(
      resolveChatEngine({
        serverEngine: 'nim',
        selectedModel: 'short',
      }),
    ).toBe('nim');
    expect(resolveChatEngine({ selectedModel: 'gpt-5' })).toBe('cloud');
    expect(resolveChatEngine({ selectedModel: 'qwen3:8b' })).toBe('ollama');
  });
});

describe('audioFromCompletionChunk', () => {
  it('reads audio from the completion that produced it', () => {
    expect(
      audioFromCompletionChunk({ audio: { url: '/api/digest/audio' } }),
    ).toEqual({ url: '/api/digest/audio' });
  });

  it('returns undefined for an ordinary reply', () => {
    expect(audioFromCompletionChunk({ usage: { total_tokens: 7 } })).toBeUndefined();
  });

  it('ignores an audio object without a usable url', () => {
    expect(audioFromCompletionChunk({ audio: {} })).toBeUndefined();
    expect(audioFromCompletionChunk({ audio: { url: '' } })).toBeUndefined();
    expect(audioFromCompletionChunk({ audio: { url: '   ' } })).toBeUndefined();
    expect(audioFromCompletionChunk({ audio: { url: 42 } })).toBeUndefined();
  });

  it('survives malformed chunks', () => {
    expect(audioFromCompletionChunk(undefined)).toBeUndefined();
    expect(audioFromCompletionChunk(null)).toBeUndefined();
    expect(audioFromCompletionChunk('nope')).toBeUndefined();
    expect(audioFromCompletionChunk({ audio: 'nope' })).toBeUndefined();
  });
});

describe('toSpeakableText', () => {
  it('removes emphasis markers so they are not read aloud', () => {
    expect(toSpeakableText('This is **very important** and *useful*.')).toBe(
      'This is very important and useful.',
    );
  });

  it('drops headings, bullets and numbering and pauses between lines', () => {
    const out = toSpeakableText('## Steps\n- first\n- second\n1. third');
    expect(out).toBe('Steps. first. second. third.');
  });

  it('keeps link text, drops URLs and inline code ticks', () => {
    expect(toSpeakableText('See [the docs](https://x.dev/a) and run `ls` now. https://x.dev')).toBe(
      'See the docs and run ls now.',
    );
  });

  it('replaces code blocks and removes emoji and think tags', () => {
    const out = toSpeakableText('<think>hmm</think>Done 😀\n```py\nprint(1)\n```');
    expect(out).toContain('code block omitted');
    expect(out).not.toMatch(/print|😀|think|hmm/);
  });

  it('keeps snake_case words intact', () => {
    expect(toSpeakableText('use file_read now')).toBe('use file_read now');
  });
});

describe('isEmbedOnlyModel', () => {
  it.each([
    'nomic-embed-text',
    'mxbai-embed-large',
    'text-embedding-3-small',
    'all-minilm:latest',
    'hf.co/BAAI/bge-m3:latest',
  ])('classifies %s as embedding-only', (modelId) => {
    expect(isEmbedOnlyModel(modelId)).toBe(true);
  });

  it.each(['qwen3.5:4b', 'codegemma:7b'])('keeps %s available for chat', (modelId) => {
    expect(isEmbedOnlyModel(modelId)).toBe(false);
  });
});

describe('ensureRandomUUID', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('adds a v4 randomUUID when the context is insecure (no crypto.randomUUID)', () => {
    const fake = {
      getRandomValues: (a: Uint8Array) => {
        for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 0xff;
        return a;
      },
    } as unknown as Crypto;
    expect(typeof fake.randomUUID).toBe('undefined');
    ensureRandomUUID(fake);
    expect(fake.randomUUID()).toMatch(UUID_V4);
  });

  it('generates different values with real randomness', () => {
    const real = {
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(a),
    } as unknown as Crypto;
    ensureRandomUUID(real);
    const ids = new Set(Array.from({ length: 50 }, () => real.randomUUID()));
    expect(ids.size).toBe(50);
    ids.forEach((id) => expect(id).toMatch(UUID_V4));
  });

  it('does not replace an existing randomUUID', () => {
    const original = () => '00000000-0000-4000-8000-000000000000' as ReturnType<Crypto['randomUUID']>;
    const secure = { randomUUID: original, getRandomValues: () => new Uint8Array(0) } as unknown as Crypto;
    ensureRandomUUID(secure);
    expect(secure.randomUUID).toBe(original);
  });
});

describe('user time zone', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    (globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, String(v)),
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  });

  it('uses the device zone unless Settings picks one', () => {
    expect(resolveTimeZone('')).toBe(deviceTimeZone());
    expect(resolveTimeZone('Africa/Cairo')).toBe('Africa/Cairo');
    expect(resolveTimeZone('Not/AZone')).toBe(deviceTimeZone());
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true);
  });

  it('labels the UTC offset', () => {
    expect(utcOffsetLabel('Asia/Tokyo')).toBe('UTC+09:00');
    expect(utcOffsetLabel('UTC')).toBe('UTC+00:00');
  });

  it('sends the device zone, or the one picked in Settings', () => {
    expect(timeZoneHeaders()).toEqual({ [TIMEZONE_HEADER]: deviceTimeZone() });
    localStorage.setItem('openjarvis-settings', JSON.stringify({ timeZone: 'Africa/Cairo' }));
    expect(timeZoneHeaders()).toEqual({ [TIMEZONE_HEADER]: 'Africa/Cairo' });
  });
});

describe('serializeToolCallArguments', () => {
  it('preserves JSON strings', () => {
    expect(serializeToolCallArguments('{"query":"python"}')).toBe(
      '{"query":"python"}',
    );
  });

  it('serializes parsed argument objects', () => {
    expect(serializeToolCallArguments({ query: 'python' })).toBe(
      '{"query":"python"}',
    );
  });

  it('uses an empty string for missing arguments', () => {
    expect(serializeToolCallArguments(null)).toBe('');
    expect(serializeToolCallArguments(undefined)).toBe('');
  });
});
