"""Offline tests for GraphStore identity, queries, filtering, and deletion."""
from contextlib import contextmanager
import json

from app.graph.neo4j_store import Neo4jStore
from app.schemas.models import Entity, ExtractionResult, Relation


class Result:
    def __init__(self, one=None, rows=None):
        self.one = one
        self.rows = rows or []
    def single(self): return self.one
    def data(self): return self.rows


class Session:
    def __init__(self, driver): self.driver = driver
    def __enter__(self): return self
    def __exit__(self, *_): return False
    def run(self, query, **params):
        self.driver.calls.append((query, params))
        if "RETURN e.properties_json AS properties_json" in query:
            return Result({"properties_json": '{"source":"existing"}'})
        if "RETURN e, r, target" in query:
            return Result(rows=[{"e": {"entity_id": "e1", "name": "Alpha", "type": "concept",
                                          "properties_json": '{"x":1}'},
                                "r": {"edge_id": "r1", "type": "related_to", "document_ids": ["d1"],
                                      "properties_json": "{}", "manual": False},
                                "target": {"entity_id": "e2", "name": "Beta", "type": "concept",
                                           "properties_json": "{}"}}])
        if "collect(DISTINCT d.document_id)" in query:
            return Result(rows=[{"entity_id": "e1", "document_ids": ["d1", "d2"], "chunk_ids": ["c1"]}])
        return Result()


class Driver:
    def __init__(self): self.calls = []
    @contextmanager
    def session(self): yield Session(self)


def test_upsert_is_owner_scoped_parameterized_and_preserves_existing_properties():
    store = Neo4jStore(); store.driver = Driver()
    result = ExtractionResult(
        entities=[Entity(name=" Alpha  ", type="concept", chunk_ids=["c1"], properties={"new": 2})],
        relations=[Relation(source="Alpha", target="Beta", type="supports", properties={"confidence": 0.8})],
    )
    store.upsert_document("owner-A", "doc-A", [], result)
    assert len(store.driver.calls) >= 3
    assert all("owner-A" not in query for query, _ in store.driver.calls)
    assert all(params.get("owner_id") == "owner-A" for _, params in store.driver.calls)
    merge_call = next(call for call in store.driver.calls if "MERGE (e:Entity" in call[0])
    assert merge_call[1]["normalized"] == "alpha"
    assert '"new": 2' in next(params["properties_json"] for query, params in store.driver.calls
                                    if "SET e.properties_json = $properties_json" in query)


def test_subgraph_has_stable_ids_and_document_provenance():
    store = Neo4jStore(); store.driver = Driver()
    graph = store.subgraph("owner-A", {"document_id": "d1", "entity_type": "concept", "limit": 8})
    assert graph["nodes"][0]["id"] == "e1"
    assert graph["nodes"][0]["document_ids"] == ["d1", "d2"]
    assert graph["edges"][0]["id"] == "r1"
    query, params = next(call for call in store.driver.calls if "RETURN e, r, target" in call[0])
    assert "e.type = $entity_type" in query
    assert params["document_id"] == "d1" and params["owner_id"] == "owner-A"
    assert params["limit"] == 8


def test_document_delete_is_scoped_and_preserves_shared_or_manual_graph_items():
    store = Neo4jStore(); store.driver = Driver()
    store.delete_document("owner-A", "doc-A")
    assert len(store.driver.calls) == 3
    assert all(params == {"owner_id": "owner-A", "document_id": "doc-A"}
               for _, params in store.driver.calls)
    assert "manual" in store.driver.calls[0][0]
    assert "remaining = 0" in store.driver.calls[1][0]


def test_unconfigured_connection_is_optional(monkeypatch):
    class Settings:
        neo4j_uri = ""; neo4j_username = ""; neo4j_password = ""
    monkeypatch.setattr("app.graph.neo4j_store.get_settings", lambda: Settings())
    store = Neo4jStore()
    assert store.connect() is False
    assert store.driver is None


def test_connect_verifies_connection_migrates_legacy_shape_and_initializes_indexes(monkeypatch):
    class Settings:
        neo4j_uri = "neo4j+s://example.invalid"; neo4j_username = "user"; neo4j_password = "private"
    driver = Driver()
    driver.verified = False
    driver.verify_connectivity = lambda: setattr(driver, "verified", True)
    driver.close = lambda: None
    monkeypatch.setattr("app.graph.neo4j_store.get_settings", lambda: Settings())
    monkeypatch.setattr("app.graph.neo4j_store.GraphDatabase.driver", lambda *args, **kwargs: driver)
    store = Neo4jStore()
    assert store.connect() is True
    assert driver.verified and store.driver is driver
    assert any("CREATE CONSTRAINT entity_owner_identity" in query for query, _ in driver.calls)
    assert any("CREATE INDEX entity_owner_type" in query for query, _ in driver.calls)
