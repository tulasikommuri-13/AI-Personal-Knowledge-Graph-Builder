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
        if "RETURN e, properties(r) AS r, target" in query:
            return Result(rows=[{"e": {"entity_id": "e1", "name": "Alpha", "type": "concept",
                                          "properties_json": '{"x":1}'},
                                "r": {"edge_id": "r1", "type": "related_to", "document_ids": ["d1"],
                                      "properties_json": '{"evidence":[{"chunk_id":"c1","page":2}]}',
                                      "manual": False},
                                "target": {"entity_id": "e2", "name": "Beta", "type": "concept",
                                           "properties_json": "{}"}}])
        if "RETURN e, r, target" in query:
            # Neo4j driver 6.4.1 exposes a selected relationship as a tuple
            # (start node, relationship type, end node) in Result.data().
            return Result(rows=[{"e": {"entity_id": "e1", "name": "Alpha", "type": "concept",
                                          "properties_json": '{"x":1}'},
                                "r": ({"entity_id": "e1"}, "related_to", {"entity_id": "e2"}),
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


def test_subgraph_projects_relationship_properties_for_driver_641_tuple_results():
    store = Neo4jStore(); store.driver = Driver()
    graph = store.subgraph("owner-A", {"document_id": "d1", "entity_type": "concept", "limit": 8})
    assert graph["nodes"][0]["id"] == "e1"
    assert graph["nodes"][0]["document_ids"] == ["d1", "d2"]
    assert graph["edges"][0]["id"] == "r1"
    assert graph["edges"][0]["document_ids"] == ["d1"]
    assert graph["edges"][0]["manual"] is False
    assert graph["edges"][0]["properties"] == {"evidence": [{"chunk_id": "c1", "page": 2}]}
    query, params = next(call for call in store.driver.calls
                        if "RETURN e, properties(r) AS r, target" in call[0])
    assert "RETURN e, r, target" not in query
    assert "e.type = $entity_type" in query
    assert params["document_id"] == "d1" and params["owner_id"] == "owner-A"
    assert params["limit"] == 8


def test_driver_641_tuple_relationship_shape_cannot_break_subgraph_readback():
    store = Neo4jStore(); store.driver = Driver()
    store.driver.calls = []
    store.subgraph("owner-A", {"document_id": "d1"})
    query, _ = next(call for call in store.driver.calls
                    if "RETURN e, properties(r) AS r, target" in call[0])
    assert "properties(r) AS r" in query


def test_document_delete_is_scoped_and_preserves_shared_or_manual_graph_items():
    store = Neo4jStore(); store.driver = Driver()
    store.delete_document("owner-A", "doc-A")
    assert len(store.driver.calls) == 4
    assert all(params.get("owner_id") == "owner-A" for _, params in store.driver.calls)
    assert all(params.get("document_id") == "doc-A" for query, params in store.driver.calls
               if "document_id" in params)
    assert "properties_json" in store.driver.calls[0][0]
    assert "manual" in store.driver.calls[1][0]
    assert "remaining = 0" in store.driver.calls[2][0]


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


def test_legacy_migration_backfills_parallel_relationships_without_deleting_them():
    class Relationship(dict):
        def __init__(self, element_id, **values):
            super().__init__(values)
            self.element_id = element_id

    a = {"entity_id": "e1"}
    b = {"entity_id": "e2"}
    legacy = [
        {"a": a, "b": b, "r": Relationship("rel-1", owner_id="owner", document_id="d1",
                                                  relation_type="supports", evidence="first")},
        {"a": a, "b": b, "r": Relationship("rel-2", owner_id="owner", document_id="d2",
                                                  relation_type="supports", evidence="second")},
    ]

    class MigrationSession:
        def __init__(self): self.calls = []
        def __enter__(self): return self
        def __exit__(self, *_): return False
        def run(self, query, **params):
            self.calls.append((query, params))
            return Result(rows=legacy if "RETURN a, r, b" in query else [])

    class MigrationDriver:
        def __init__(self): self.session_instance = MigrationSession()
        @contextmanager
        def session(self): yield self.session_instance

    driver = MigrationDriver()
    Neo4jStore._migrate_legacy_graph(driver)
    updates = [(query, params) for query, params in driver.session_instance.calls
               if "SET r.edge_id" in query]
    assert len(updates) == 2
    assert {params["relationship_element_id"] for _, params in updates} == {"rel-1", "rel-2"}
    assert len({params["edge_id"] for _, params in updates}) == 2
    assert all("DELETE" not in query for query, _ in driver.session_instance.calls)
    assert [params["document_ids"] for _, params in updates] == [["d1"], ["d2"]]
