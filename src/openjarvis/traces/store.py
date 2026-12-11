"""SQLite-backed TraceStore with synchronized FTS5 search index (#1138)."""

from __future__ import annotations

import json
import sqlite3
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping


def _quote_fts_query(query: str) -> str:
    """Safely quote search tokens for SQLite FTS5 MATCH queries."""
    tokens = [part.replace('"', "").strip() for part in query.split()]
    cleaned = [f'"{tok}"' for tok in tokens if tok]
    return " AND ".join(cleaned)


@dataclass
class TraceRecord:
    """Structured representation of a persisted agent execution trace."""

    trace_id: str
    query: str = ""
    agent: str = ""
    model: str = ""
    engine: str = ""
    result: str = ""
    outcome: str | None = None
    feedback: float | None = None
    started_at: float = 0.0
    ended_at: float = 0.0
    total_tokens: int = 0
    total_latency_seconds: float = 0.0
    steps: list[dict[str, Any]] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "trace_id": self.trace_id,
            "query": self.query,
            "agent": self.agent,
            "model": self.model,
            "engine": self.engine,
            "result": self.result,
            "outcome": self.outcome,
            "feedback": self.feedback,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "total_tokens": self.total_tokens,
            "total_latency_seconds": self.total_latency_seconds,
            "steps": self.steps,
            "metadata": self.metadata,
        }


class TraceStore:
    """SQLite persistence for traces with trigger-synchronized FTS5 full-text search."""

    def __init__(self, db_path: str | Path = ":memory:") -> None:
        self._db_path = str(db_path)
        if self._db_path != ":memory:":
            Path(self._db_path).expanduser().parent.mkdir(parents=True, exist_ok=True)
            resolved = str(Path(self._db_path).expanduser())
        else:
            resolved = ":memory:"

        self._conn = sqlite3.connect(resolved, timeout=10.0)
        self._conn.row_factory = sqlite3.Row
        if resolved != ":memory:":
            try:
                self._conn.execute("PRAGMA journal_mode=WAL")
            except sqlite3.OperationalError:
                pass
        self._init_schema()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS traces (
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
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS traces_fts USING fts5(
                query,
                result,
                agent,
                model,
                content='traces',
                content_rowid='rowid',
                tokenize='unicode61'
            );
            CREATE TRIGGER IF NOT EXISTS traces_ai AFTER INSERT ON traces BEGIN
                INSERT INTO traces_fts(rowid, query, result, agent, model)
                VALUES (new.rowid, new.query, new.result, new.agent, new.model);
            END;
            CREATE TRIGGER IF NOT EXISTS traces_ad AFTER DELETE ON traces BEGIN
                INSERT INTO traces_fts(traces_fts, rowid, query, result, agent, model)
                VALUES ('delete', old.rowid, old.query, old.result, old.agent, old.model);
            END;
            CREATE TRIGGER IF NOT EXISTS traces_au AFTER UPDATE ON traces BEGIN
                INSERT INTO traces_fts(traces_fts, rowid, query, result, agent, model)
                VALUES ('delete', old.rowid, old.query, old.result, old.agent, old.model);
                INSERT INTO traces_fts(rowid, query, result, agent, model)
                VALUES (new.rowid, new.query, new.result, new.agent, new.model);
            END;
            """
        )
        self._ensure_search_index_synced()

    def _ensure_search_index_synced(self) -> None:
        """Backfill FTS5 automatically when opening legacy databases or drifted indexes."""
        trace_count = self._conn.execute("SELECT COUNT(*) FROM traces").fetchone()[0]
        try:
            indexed_count = self._conn.execute(
                "SELECT COUNT(*) FROM traces_fts_docsize"
            ).fetchone()[0]
        except sqlite3.OperationalError:
            indexed_count = -1
        if trace_count != indexed_count:
            self.rebuild_search_index()

    def rebuild_search_index(self) -> None:
        """Rebuild the FTS5 index from the authoritative `traces` table."""
        with self._conn:
            self._conn.execute("INSERT INTO traces_fts(traces_fts) VALUES('rebuild')")

    def save(self, trace: TraceRecord | Mapping[str, Any]) -> None:
        """Insert or update a trace while keeping `traces_fts` synchronized via triggers."""
        data = trace.to_dict() if isinstance(trace, TraceRecord) else dict(trace)
        now = time.time()
        steps_json = json.dumps(data.get("steps", []))
        metadata_json = json.dumps(data.get("metadata", {}))

        with self._conn:
            self._conn.execute(
                """
                INSERT INTO traces (
                    trace_id, query, agent, model, engine, result, outcome, feedback,
                    started_at, ended_at, total_tokens, total_latency_seconds,
                    steps_json, metadata_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(trace_id) DO UPDATE SET
                    query = excluded.query,
                    agent = excluded.agent,
                    model = excluded.model,
                    engine = excluded.engine,
                    result = excluded.result,
                    outcome = excluded.outcome,
                    feedback = excluded.feedback,
                    started_at = excluded.started_at,
                    ended_at = excluded.ended_at,
                    total_tokens = excluded.total_tokens,
                    total_latency_seconds = excluded.total_latency_seconds,
                    steps_json = excluded.steps_json,
                    metadata_json = excluded.metadata_json
                """,
                (
                    str(data["trace_id"]),
                    str(data.get("query", "")),
                    str(data.get("agent", "")),
                    str(data.get("model", "")),
                    str(data.get("engine", "")),
                    str(data.get("result", "")),
                    data.get("outcome"),
                    data.get("feedback"),
                    float(data.get("started_at", now)),
                    float(data.get("ended_at", now)),
                    int(data.get("total_tokens", 0)),
                    float(data.get("total_latency_seconds", 0.0)),
                    steps_json,
                    metadata_json,
                ),
            )

    def get(self, trace_id: str) -> TraceRecord | None:
        row = self._conn.execute(
            "SELECT * FROM traces WHERE trace_id = ?", (trace_id,)
        ).fetchone()
        return self._row_to_record(row) if row is not None else None

    def list_traces(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        since: float | None = None,
        agent: str | None = None,
    ) -> list[TraceRecord]:
        clauses: list[str] = []
        params: list[Any] = []
        if since is not None:
            clauses.append("started_at >= ?")
            params.append(float(since))
        if agent is not None:
            clauses.append("agent = ?")
            params.append(agent)

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM traces {where} ORDER BY started_at DESC LIMIT ? OFFSET ?"
        params.extend([int(limit), int(offset)])
        rows = self._conn.execute(sql, params).fetchall()
        return [self._row_to_record(row) for row in rows]

    def update_feedback(self, trace_id: str, score: float) -> bool:
        with self._conn:
            cur = self._conn.execute(
                "UPDATE traces SET feedback = ? WHERE trace_id = ?",
                (float(score), trace_id),
            )
            return cur.rowcount > 0

    def delete(self, trace_id: str) -> bool:
        with self._conn:
            cur = self._conn.execute(
                "DELETE FROM traces WHERE trace_id = ?",
                (trace_id,),
            )
            return cur.rowcount > 0

    def search(
        self,
        query: str,
        *,
        agent: str | None = None,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Full-text search across traces using the synchronized FTS5 index."""
        fts_query = _quote_fts_query(query)
        if not fts_query:
            return []

        if agent is not None:
            sql = """
                SELECT t.*
                FROM traces_fts
                JOIN traces t ON traces_fts.rowid = t.rowid
                WHERE traces_fts MATCH ? AND t.agent = ?
                ORDER BY bm25(traces_fts), t.started_at DESC
                LIMIT ?
            """
            params: list[Any] = [fts_query, agent, int(limit)]
        else:
            sql = """
                SELECT t.*
                FROM traces_fts
                JOIN traces t ON traces_fts.rowid = t.rowid
                WHERE traces_fts MATCH ?
                ORDER BY bm25(traces_fts), t.started_at DESC
                LIMIT ?
            """
            params = [fts_query, int(limit)]

        rows = self._conn.execute(sql, params).fetchall()
        return [self._row_to_record(row).to_dict() for row in rows]

    def count(self) -> int:
        return int(self._conn.execute("SELECT COUNT(*) FROM traces").fetchone()[0])

    def close(self) -> None:
        self._conn.close()

    def __enter__(self) -> TraceStore:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    @staticmethod
    def _row_to_record(row: sqlite3.Row) -> TraceRecord:
        try:
            steps = json.loads(row["steps_json"] or "[]")
        except json.JSONDecodeError:
            steps = []
        try:
            metadata = json.loads(row["metadata_json"] or "{}")
        except json.JSONDecodeError:
            metadata = {}
        return TraceRecord(
            trace_id=row["trace_id"],
            query=row["query"] or "",
            agent=row["agent"] or "",
            model=row["model"] or "",
            engine=row["engine"] or "",
            result=row["result"] or "",
            outcome=row["outcome"],
            feedback=row["feedback"],
            started_at=float(row["started_at"] or 0.0),
            ended_at=float(row["ended_at"] or 0.0),
            total_tokens=int(row["total_tokens"] or 0),
            total_latency_seconds=float(row["total_latency_seconds"] or 0.0),
            steps=steps,
            metadata=metadata,
        )
