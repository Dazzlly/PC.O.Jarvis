//! TraceStore — SQLite persistence for traces with synchronized FTS5 search (#1138).

use openjarvis_core::{OpenJarvisError, Trace};
use parking_lot::Mutex;
use rusqlite::Connection;
use std::path::{Path, PathBuf};

/// Quote each whitespace-separated search term for safe FTS5 MATCH queries.
fn build_fts_query(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|raw| raw.replace('"', ""))
        .filter(|term| !term.is_empty())
        .map(|term| format!("\"{term}\""))
        .collect();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" AND "))
    }
}

pub struct TraceStore {
    conn: Mutex<Connection>,
    _db_path: PathBuf,
}

impl TraceStore {
    pub fn new(db_path: &Path) -> Result<Self, OpenJarvisError> {
        if let Some(parent) = db_path.parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e)))?;
        }

        let conn = Connection::open(db_path)
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        conn.busy_timeout(std::time::Duration::from_secs(10))
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        if db_path != Path::new(":memory:") {
            let _ = conn.query_row("PRAGMA journal_mode=WAL", [], |row| {
                row.get::<_, String>(0)
            });
        }

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS traces (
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
            END;",
        )
        .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        // Backfill or repair FTS5 index if opening a pre-existing database created
        // before triggers were installed or whose inverted index drifted from `traces`.
        // Note: `SELECT COUNT(*) FROM traces_fts` reads the external content table,
        // whereas `traces_fts_docsize` reflects the actual indexed FTS5 documents.
        let trace_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM traces", [], |row| row.get(0))
            .unwrap_or(0);
        let indexed_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM traces_fts_docsize", [], |row| row.get(0))
            .unwrap_or(-1);
        if trace_count != indexed_count {
            conn.execute("INSERT INTO traces_fts(traces_fts) VALUES('rebuild')", [])
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
        }

        Ok(Self {
            conn: Mutex::new(conn),
            _db_path: db_path.to_path_buf(),
        })
    }

    pub fn in_memory() -> Result<Self, OpenJarvisError> {
        Self::new(Path::new(":memory:"))
    }

    pub fn save(&self, trace: &Trace) -> Result<(), OpenJarvisError> {
        let steps_json = serde_json::to_string(&trace.steps).unwrap_or_default();
        let metadata_json = serde_json::to_string(&trace.metadata).unwrap_or_default();

        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO traces
                (trace_id, query, agent, model, engine, result, outcome, feedback,
                 started_at, ended_at, total_tokens, total_latency_seconds,
                 steps_json, metadata_json)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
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
                metadata_json = excluded.metadata_json",
            rusqlite::params![
                trace.trace_id,
                trace.query,
                trace.agent,
                trace.model,
                trace.engine,
                trace.result,
                trace.outcome,
                trace.feedback,
                trace.started_at,
                trace.ended_at,
                trace.total_tokens,
                trace.total_latency_seconds,
                steps_json,
                metadata_json,
            ],
        )
        .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        Ok(())
    }

    pub fn update_feedback(&self, trace_id: &str, feedback: f64) -> Result<bool, OpenJarvisError> {
        let conn = self.conn.lock();
        let changed = conn
            .execute(
                "UPDATE traces SET feedback = ?1 WHERE trace_id = ?2",
                rusqlite::params![feedback, trace_id],
            )
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
        Ok(changed > 0)
    }

    pub fn delete(&self, trace_id: &str) -> Result<bool, OpenJarvisError> {
        let conn = self.conn.lock();
        let changed = conn
            .execute(
                "DELETE FROM traces WHERE trace_id = ?1",
                rusqlite::params![trace_id],
            )
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
        Ok(changed > 0)
    }

    pub fn rebuild_search_index(&self) -> Result<(), OpenJarvisError> {
        let conn = self.conn.lock();
        conn.execute("INSERT INTO traces_fts(traces_fts) VALUES('rebuild')", [])
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
        Ok(())
    }

    pub fn search(
        &self,
        query: &str,
        agent: Option<&str>,
        limit: usize,
    ) -> Result<Vec<Trace>, OpenJarvisError> {
        let Some(fts_query) = build_fts_query(query) else {
            return Ok(Vec::new());
        };

        let conn = self.conn.lock();
        let rows: Vec<Trace> = if let Some(agent_name) = agent {
            let mut stmt = conn
                .prepare(
                    "SELECT t.trace_id, t.query, t.agent, t.model, t.engine, t.result,
                            t.outcome, t.feedback, t.started_at, t.ended_at,
                            t.total_tokens, t.total_latency_seconds,
                            t.steps_json, t.metadata_json
                     FROM traces_fts
                     JOIN traces t ON traces_fts.rowid = t.rowid
                     WHERE traces_fts MATCH ?1 AND t.agent = ?2
                     ORDER BY bm25(traces_fts), t.started_at DESC
                     LIMIT ?3",
                )
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
            let collected: Vec<Trace> = stmt
                .query_map(
                    rusqlite::params![fts_query, agent_name, limit as i64],
                    map_trace_row,
                )
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?
                .filter_map(|r| r.ok())
                .collect();
            collected
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT t.trace_id, t.query, t.agent, t.model, t.engine, t.result,
                            t.outcome, t.feedback, t.started_at, t.ended_at,
                            t.total_tokens, t.total_latency_seconds,
                            t.steps_json, t.metadata_json
                     FROM traces_fts
                     JOIN traces t ON traces_fts.rowid = t.rowid
                     WHERE traces_fts MATCH ?1
                     ORDER BY bm25(traces_fts), t.started_at DESC
                     LIMIT ?2",
                )
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
            let collected: Vec<Trace> = stmt
                .query_map(rusqlite::params![fts_query, limit as i64], map_trace_row)
                .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?
                .filter_map(|r| r.ok())
                .collect();
            collected
        };

        Ok(rows)
    }

    pub fn get(&self, trace_id: &str) -> Result<Option<Trace>, OpenJarvisError> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare(
                "SELECT trace_id, query, agent, model, engine, result, outcome, feedback,
                        started_at, ended_at, total_tokens, total_latency_seconds,
                        steps_json, metadata_json
                 FROM traces WHERE trace_id = ?1",
            )
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        let result = stmt.query_row(rusqlite::params![trace_id], map_trace_row).ok();

        Ok(result)
    }

    pub fn list_traces(
        &self,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<Trace>, OpenJarvisError> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare(
                "SELECT trace_id, query, agent, model, engine, result, outcome, feedback,
                        started_at, ended_at, total_tokens, total_latency_seconds,
                        steps_json, metadata_json
                 FROM traces ORDER BY started_at DESC LIMIT ?1 OFFSET ?2",
            )
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;

        let traces = stmt
            .query_map(rusqlite::params![limit as i64, offset as i64], map_trace_row)
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?
            .filter_map(|r| r.ok())
            .collect();

        Ok(traces)
    }

    pub fn count(&self) -> Result<usize, OpenJarvisError> {
        let conn = self.conn.lock();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM traces", [], |row| row.get(0))
            .map_err(|e| OpenJarvisError::Io(std::io::Error::other(e.to_string())))?;
        Ok(count as usize)
    }
}

fn map_trace_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Trace> {
    Ok(Trace {
        trace_id: row.get(0)?,
        query: row.get(1)?,
        agent: row.get(2)?,
        model: row.get(3)?,
        engine: row.get(4)?,
        result: row.get(5)?,
        outcome: row.get(6)?,
        feedback: row.get(7)?,
        started_at: row.get(8)?,
        ended_at: row.get(9)?,
        total_tokens: row.get(10)?,
        total_latency_seconds: row.get(11)?,
        steps: row
            .get::<_, String>(12)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default(),
        metadata: row
            .get::<_, String>(13)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_trace_store_save_and_get() {
        let store = TraceStore::in_memory().unwrap();
        let trace = Trace {
            trace_id: "test123".into(),
            query: "What is 2+2?".into(),
            agent: "simple".into(),
            model: "qwen3:8b".into(),
            result: "4".into(),
            ..Default::default()
        };

        store.save(&trace).unwrap();
        let retrieved = store.get("test123").unwrap().unwrap();
        assert_eq!(retrieved.query, "What is 2+2?");
        assert_eq!(retrieved.result, "4");
    }

    #[test]
    fn test_trace_store_list() {
        let store = TraceStore::in_memory().unwrap();
        for i in 0..5 {
            let trace = Trace {
                trace_id: format!("t{i}"),
                query: format!("query {i}"),
                ..Default::default()
            };
            store.save(&trace).unwrap();
        }
        assert_eq!(store.count().unwrap(), 5);
        let list = store.list_traces(3, 0).unwrap();
        assert_eq!(list.len(), 3);
    }

    #[test]
    fn test_trace_fts_sync_on_insert_update_and_delete() {
        let store = TraceStore::in_memory().unwrap();
        let mut trace = Trace {
            trace_id: "sync-1".into(),
            query: "quantum entanglement briefing".into(),
            agent: "research".into(),
            model: "qwen3:14b".into(),
            result: "initial summary".into(),
            ..Default::default()
        };
        store.save(&trace).unwrap();

        let hits = store.search("quantum", Some("research"), 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].trace_id, "sync-1");

        // Update existing trace: old query term must no longer match, new term must match.
        trace.query = "compiler optimization passes".into();
        trace.result = "updated summary".into();
        store.save(&trace).unwrap();

        assert!(store.search("quantum", None, 10).unwrap().is_empty());
        let updated_hits = store.search("compiler", None, 10).unwrap();
        assert_eq!(updated_hits.len(), 1);
        assert_eq!(updated_hits[0].result, "updated summary");

        // Delete trace: FTS5 index must immediately drop it.
        assert!(store.delete("sync-1").unwrap());
        assert!(store.search("compiler", None, 10).unwrap().is_empty());
    }
}
