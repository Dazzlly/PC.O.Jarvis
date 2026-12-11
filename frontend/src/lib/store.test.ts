import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ModelInfo } from '../types';

const CONVERSATIONS_KEY = 'openjarvis-conversations';

class MemoryStorage {
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

const model = (id: string): ModelInfo => ({
  id,
  object: 'model',
  created: 0,
  owned_by: 'openjarvis',
});

beforeEach(() => {
  vi.resetModules();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage =
    new MemoryStorage();
});

afterEach(() => {
  (globalThis as unknown as { localStorage?: MemoryStorage }).localStorage =
    undefined;
});

async function freshStore() {
  return (await import('./store')).useAppStore;
}

describe('setModels', () => {
  it('does not select an embedding-only model', async () => {
    const useAppStore = await freshStore();

    useAppStore.getState().setModels([model('nomic-embed-text')]);

    expect(useAppStore.getState().selectedModel).toBe('');
  });

  it('clears a missing selection when no chat fallback exists', async () => {
    const useAppStore = await freshStore();
    useAppStore.getState().setSelectedModel('deleted-chat-model');

    useAppStore.getState().setModels([model('nomic-embed-text')]);

    expect(useAppStore.getState().selectedModel).toBe('');
  });

  it('replaces an embedding selection with an available chat model', async () => {
    const useAppStore = await freshStore();
    useAppStore.getState().setSelectedModel('all-minilm:latest');

    useAppStore.getState().setModels([
      model('all-minilm:latest'),
      model('qwen3.5:4b'),
    ]);

    expect(useAppStore.getState().selectedModel).toBe('qwen3.5:4b');
  });
});

describe('conversation stream ownership', () => {
  it('persists background stream updates without replacing the active messages', async () => {
    const store = await freshStore();
    const sourceId = store.getState().createConversation('test-model');
    store.getState().addMessage(sourceId, {
      id: 'assistant',
      role: 'assistant',
      content: '',
      timestamp: 1,
    });

    const activeId = store.getState().createConversation('test-model');
    store.getState().setStreamState({
      conversationId: sourceId,
      isStreaming: true,
      content: 'streamed response',
    });
    store.getState().updateLastAssistant(sourceId, 'streamed response');

    expect(store.getState().activeId).toBe(activeId);
    expect(store.getState().messages).toEqual([]);

    store.getState().selectConversation(sourceId);
    expect(store.getState().messages).toHaveLength(1);
    expect(store.getState().messages[0].content).toBe('streamed response');
  });

  it('keeps the stream-owning conversation until generation stops', async () => {
    const store = await freshStore();
    const sourceId = store.getState().createConversation('test-model');
    const activeId = store.getState().createConversation('test-model');
    store.getState().setStreamState({
      conversationId: sourceId,
      isStreaming: true,
    });

    store.getState().deleteConversation(sourceId);
    expect(
      store.getState().conversations.map((conversation) => conversation.id),
    ).toContain(sourceId);
    expect(store.getState().activeId).toBe(activeId);

    store.getState().resetStream();
    store.getState().deleteConversation(sourceId);
    expect(
      store.getState().conversations.map((conversation) => conversation.id),
    ).not.toContain(sourceId);
  });
});

describe('persisted tool calls', () => {
  it('repairs parsed argument objects while loading conversations', async () => {
    localStorage.setItem(
      CONVERSATIONS_KEY,
      JSON.stringify({
        version: 1,
        activeId: 'conversation-1',
        conversations: {
          'conversation-1': {
            id: 'conversation-1',
            title: 'Broken chat',
            createdAt: 1,
            updatedAt: 1,
            model: 'test-model',
            messages: [
              {
                id: 'assistant-1',
                role: 'assistant',
                content: '',
                timestamp: 1,
                toolCalls: [
                  {
                    id: 'call-1',
                    tool: 'web_search',
                    arguments: { query: 'python' },
                    status: 'success',
                  },
                ],
              },
            ],
          },
        },
      }),
    );

    const useAppStore = await freshStore();

    expect(useAppStore.getState().messages[0].toolCalls?.[0].arguments).toBe(
      '{"query":"python"}',
    );
    const repaired = JSON.parse(localStorage.getItem(CONVERSATIONS_KEY) ?? '{}');
    expect(
      repaired.conversations['conversation-1'].messages[0].toolCalls[0].arguments,
    ).toBe('{"query":"python"}');
  });

  it('keeps repaired conversations in memory when writeback fails', async () => {
    localStorage.setItem(
      CONVERSATIONS_KEY,
      JSON.stringify({
        version: 1,
        activeId: 'conversation-1',
        conversations: {
          'conversation-1': {
            id: 'conversation-1',
            title: 'Readable chat',
            createdAt: 1,
            updatedAt: 1,
            model: 'test-model',
            messages: [
              {
                id: 'assistant-1',
                role: 'assistant',
                content: '',
                timestamp: 1,
                toolCalls: [
                  {
                    id: 'call-1',
                    tool: 'web_search',
                    arguments: { query: 'python' },
                    status: 'success',
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    });

    const useAppStore = await freshStore();

    expect(useAppStore.getState().messages).toHaveLength(1);
    expect(useAppStore.getState().messages[0].toolCalls?.[0].arguments).toBe(
      '{"query":"python"}',
    );
  });
});
