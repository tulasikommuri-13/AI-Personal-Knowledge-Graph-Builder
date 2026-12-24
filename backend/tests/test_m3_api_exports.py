"""Offline tests for export formats and owner-scoped manual graph routes."""
import asyncio
import csv
import io
import xml.etree.ElementTree as ET
import pytest

from app.api import graph as graph_api
from fastapi.testclient import TestClient
from app.main import app
from app.db import mongo
from app.graph.neo4j_store import Neo4jStore


GRAPH = {"nodes": [
    {"id": "n1", "owner_id": "u1", "name": "Alpha", "type": "concept",
     "properties": {"label": "A"}, "document_ids": ["d1"], "chunk_ids": ["c1"]},
    {"id": "n2", "owner_id": "u1", "name": "Beta", "type": "concept",
     "properties": {}, "document_ids": ["d1"], "chunk_ids": []},
], "edges": [{"id": "e1", "source": "n1", "target": "n2", "type": "supports",
              "properties": {"weight": 1}, "document_ids": ["d1"], "manual": True}]}


def test_all_export_helpers_return_valid_data_and_handle_empty_graph():
    rows = list(csv.DictReader(io.StringIO(graph_api._csv(GRAPH))))
    assert len(rows) == 3 and rows[0]["record_type"] == "node"
    root = ET.fromstring(graph_api._graphml(GRAPH))
    assert root.tag.endswith("graphml")
    assert "Relationships: 1" in graph_api._markdown(GRAPH)
    assert graph_api._csv({"nodes": [], "edges": []}).count("\n") == 1
    assert "Nodes: 0" in graph_api._markdown({"nodes": [], "edges": []})
    assert ET.fromstring(graph_api._graphml({"nodes": [], "edges": []})).tag.endswith("graphml")


def test_manual_graph_routes_pass_authenticated_owner_to_store(monkeypatch):
    with pytest.raises(ValueError):
        graph_api.NodeCreate(name="   ")
    calls = []
    class Store:
        def create_node(self, owner, name, kind, properties):
            calls.append(("create_node", owner)); return {"id": "n1", "name": name}
        def update_node(self, owner, node_id, properties):
            calls.append(("update_node", owner)); return {"id": node_id}
        def create_relationship(self, owner, source, target, kind, properties):
            calls.append(("create_relationship", owner)); return {"id": "e1"}
        def update_relationship(self, owner, edge_id, kind, properties):
            calls.append(("update_relationship", owner)); return {"id": edge_id}
        def delete_relationship(self, owner, edge_id):
            calls.append(("delete_relationship", owner)); return True
        def delete_node(self, owner, node_id):
            calls.append(("delete_node", owner)); return True
    monkeypatch.setattr(graph_api.integrations, "graph_store", Store())
    user = {"_id": "owner-1"}
    node = asyncio.run(graph_api.create_node(graph_api.NodeCreate(name="Alpha"), user=user))
    asyncio.run(graph_api.update_node("n1", graph_api.NodeUpdate(properties={"x": 1}), user=user))
    asyncio.run(graph_api.create_relationship(
        graph_api.RelationshipCreate(source="n1", target="n2"), user=user))
    asyncio.run(graph_api.update_relationship(
        "e1", graph_api.RelationshipUpdate(properties={"x": 2}), user=user))
    asyncio.run(graph_api.delete_relationship("e1", user=user))
    asyncio.run(graph_api.delete_node("n1", user=user))
    assert node["id"] == "n1"
    assert [owner for _, owner in calls] == ["owner-1"] * 6


def test_metrics_endpoint_and_health_remain_available(monkeypatch):
    monkeypatch.setattr(mongo, "connect", lambda: None)
    monkeypatch.setattr(mongo, "close", lambda: None)
    monkeypatch.setattr(mongo, "client", None)
    monkeypatch.setattr(Neo4jStore, "connect", lambda self: False)
    with TestClient(app) as client:
        assert client.get("/health").json() == {"status": "healthy"}
        response = client.get("/metrics")
    assert response.status_code == 200
    assert "knovi_http_requests_total" in response.text
