"""Unit tests for TraceStore FTS5 search index synchronization (#1138)."""

from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path

from openjarvis.traces.store import TraceRecord, TraceStore


class TraceStoreFtsSyncTests(unittest.TestCase):
    def test_insert_update_delete_keep_fts_index_synchronized(self) -> None:
        with TraceStore(":memory:") as store:
            store.save(
                TraceRecord(
                    trace_id="t-1",
                    query="quantum entanglement overview",
                    agent="deep-research",
                    model="qwen3:14b",
                    result="initial Bell inequality summary",
                )
            )

            hits = store.search("quantum", agent="deep-research")
            self.assertEqual(len(hits), 1)
            self.assertEqual(hits[0]["trace_id"], "t-1")

            # Update existing trace via upsert: old terms must disappear, new terms must match.
            store.save(
                TraceRecord(
                    trace_id="t-1",
                    query="rust compiler optimization",
                    agent="deep-research",
                    model="qwen3:14b",
                    result="LLVM loop vectorization notes",
                )
            )
            self.assertEqual(store.search("quantum"), [])
            updated_hits = store.search("vectorization")
            self.assertEqual(len(updated_hits), 1)
            self.assertEqual(updated_hits[0]["trace_id"], "t-1")

            # Feedback update must not corrupt or drop FTS entries.
            self.assertTrue(store.update_feedback("t-1", 1.0))
            rec = store.get("t-1")
            self.assertIsNotNone(rec)
            self.assertEqual(rec.feedback, 1.0)
            self.assertEqual(len(store.search("compiler")), 1)

            # Deleting the trace must remove it from the FTS index immediately.
            self.assertTrue(store.delete("t-1"))
            self.assertEqual(store.search("compiler"), [])
            self.assertEqual(store.count(), 0)

    def test_legacy_database_without_fts_is_backfilled_on_open(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "legacy_traces.db"
            raw = sqlite3.connect(db_path)
            raw.execute(
                """
                CREATE TABLE traces (
                    trace_id TEXT PRIMARY KEY,
                    query TEXT DEFAULT '',
                    agent TEXT DEFAULT '',
                    model TEXT DEFAULT '',
                    engine TEXT DEFAULT '',
                    result TEXT DEFAULT '',
                    outcome TEXT,
                    feedback REAL,
                    started_at REAL DEFAULT 0,
                    ended_at REAL DEFAULT 0,
                    total_tokens INTEGER DEFAULT 0,
                    total_latency_seconds REAL DEFAULT 0,
                    steps_json TEXT DEFAULT '[]',
                    metadata_json TEXT DEFAULT '{}'
                )
                """
            )
            raw.execute(
                "INSERT INTO traces (trace_id, query, agent, result) VALUES (?, ?, ?, ?)",
                ("legacy-1", "persisted legacy memory query", "chat-simple", "recovered result"),
            )
            raw.commit()
            raw.close()

            with TraceStore(db_path) as store:
                hits = store.search("legacy")
                self.assertEqual(len(hits), 1)
                self.assertEqual(hits[0]["trace_id"], "legacy-1")

    def test_special_characters_in_search_query_do_not_error(self) -> None:
        with TraceStore(":memory:") as store:
            store.save(
                TraceRecord(
                    trace_id="t-2",
                    query="check /v1/connectors?scope=read&state=ok",
                    agent="code-assistant",
                    result="encoded safely",
                )
            )
            # FTS5 operators & quotes should be treated as literal tokens safely.
            self.assertEqual(store.search('NOT "OR" (connectors) *'), [])
            hits = store.search("encoded")
            self.assertEqual(len(hits), 1)


if __name__ == "__main__":
    unittest.main()
